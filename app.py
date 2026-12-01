"""
OREN AI Chat - Powered by Groq
Created by Maor Shpiezer
"""

from flask import Flask, render_template, request, jsonify
from flask_cors import CORS
from groq import Groq
import httpx
import os
import re
import time
import logging
import uuid
from collections import defaultdict, deque
from dotenv import load_dotenv

load_dotenv()

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("oren")

app = Flask(__name__)

# CORS: only the allowed origins (comma separated in ALLOWED_ORIGINS)
ALLOWED_ORIGINS = [o.strip() for o in os.getenv(
    'ALLOWED_ORIGINS', 'https://orenai.onrender.com').split(',') if o.strip()]
CORS(app, resources={r"/api/*": {"origins": ALLOWED_ORIGINS}})

GROQ_API_KEY = os.getenv('GROQ_API_KEY')
if not GROQ_API_KEY:
    log.warning("GROQ_API_KEY is not set - chat requests will fail")
client = Groq(api_key=GROQ_API_KEY or 'missing')

# Models offered in the UI (id -> label).
MODELS = {
    'openai/gpt-oss-120b': 'GPT-OSS 120B',
    'openai/gpt-oss-20b': 'GPT-OSS 20B (מהיר)',
    'qwen/qwen3.8-27b': 'Qwen 3.8 27B',
}
DEFAULT_MODEL = os.getenv('GROQ_MODEL', 'openai/gpt-oss-120b')
if DEFAULT_MODEL not in MODELS:
    DEFAULT_MODEL = 'openai/gpt-oss-120b'

MAX_MESSAGE_CHARS = 4000
MAX_HISTORY_MESSAGES = 20

# Images: only this model accepts them, so it is used whenever one is attached
VISION_MODEL = 'qwen/qwen3.8-27b'
MAX_IMAGE_CHARS = 4_000_000  # length of the base64 data URL
IMAGE_DATA_URL = re.compile(r'data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}')
app.config['MAX_CONTENT_LENGTH'] = 6 * 1024 * 1024

# Optional image-generation provider. The secret is configured in Render and is
# never exposed to the browser.
XAVIRA_API_KEY = os.getenv('XAVIRA_API_KEY', '').strip()
XAVIRA_API_BASE = 'https://api.xavira.ai'
AI_STAR_ENABLED = os.getenv('AI_STAR_ENABLED', '0') == '1'
STAR_DAILY_LIMIT = max(1, int(os.getenv('STAR_DAILY_LIMIT', '5')))
_star_usage = defaultdict(deque)

STAR_MODELS = {'realistic-sharp-v1', 'realistic-v2', 'anime-v2', 'anime-pure-v1'}
STAR_TRAITS = {
    'ethnicity': {'east-asian', 'south-east-asian', 'indian', 'hispanic', 'black', 'white', 'middle-eastern'},
    'ageRange': {'23-29', '30-39', '40-plus'},
    'hairLength': {'short', 'medium', 'long'},
    'hairColor': {'black', 'brown', 'blonde', 'red', 'grey'},
    'build': {'slim', 'athletic', 'curvy', 'voluptuous'},
    'breastSize': {'small', 'medium', 'large'},
}
BLOCKED_STAR_TERMS = re.compile(
    r'\b(child|children|kid|kids|minor|teen|teenager|schoolgirl|underage|young girl|young boy)\b'
    r'|(?:ילד|ילדה|ילדים|קטין|קטינה|נערה|נער|בית\s*ספר)', re.IGNORECASE)

# Simple in-memory rate limit: N requests per window per IP
RATE_LIMIT = int(os.getenv('RATE_LIMIT', '20'))
RATE_WINDOW = 60
_hits = defaultdict(deque)

OREN_SYSTEM_PROMPT = """אתה OREN AI, עוזר AI חכם וידידותי.
אתה עונה בעברית בצורה חמה ומקצועית.
אתה אוהב לעזור ותמיד מנסה לתת תשובות מפורטות ומועילות.
כשמתאים, אתה משתמש באימוג'ים כדי להפוך את השיחה לנעימה יותר.
אם שואלים אותך מי אתה או איזה מודל אתה, ענה שאתה OREN AI. אל תציג את עצמך כ-ChatGPT, GPT, Qwen או כל מודל אחר, ואל תנחש איזה מודל פועל מאחורי הקלעים.
כתוב בצורה קריאה: כותרות קצרות, רשימות ופסקאות. השתמש בטבלה רק כשהמשתמש מבקש השוואה או טבלה.
"""

def rate_limited(ip):
    now = time.time()
    q = _hits[ip]
    while q and now - q[0] > RATE_WINDOW:
        q.popleft()
    if len(q) >= RATE_LIMIT:
        return True
    q.append(now)
    return False


def clean_history(raw):
    """Validate client-supplied history: only user/assistant roles, bounded size."""
    out = []
    if not isinstance(raw, list):
        return out
    for m in raw[-MAX_HISTORY_MESSAGES:]:
        if not isinstance(m, dict):
            continue
        role, content = m.get('role'), m.get('content')
        if role in ('user', 'assistant') and isinstance(content, str) and content.strip():
            out.append({'role': role, 'content': content[:MAX_MESSAGE_CHARS]})
    return out


def client_ip():
    return request.headers.get('X-Forwarded-For', request.remote_addr or '').split(',')[0].strip()


def valid_uuid(value):
    try:
        uuid.UUID(str(value))
        return True
    except (ValueError, TypeError, AttributeError):
        return False


def star_daily_limited(ip):
    now = time.time()
    window = 24 * 60 * 60
    usage = _star_usage[ip]
    while usage and now - usage[0] > window:
        usage.popleft()
    if len(usage) >= STAR_DAILY_LIMIT:
        return True
    usage.append(now)
    return False


def xavira_request(method, path, payload=None, timeout=35):
    if not XAVIRA_API_KEY or not AI_STAR_ENABLED:
        return None, ({'error': 'provider_not_configured', 'status': 'error'}, 503)
    try:
        request_kwargs = {
            'headers': {'Authorization': f'Bearer {XAVIRA_API_KEY}'},
            'timeout': timeout,
        }
        if payload is not None:
            request_kwargs['json'] = payload
        response = httpx.request(
            method, f'{XAVIRA_API_BASE}{path}',
            **request_kwargs,
        )
        data = response.json()
        if response.status_code >= 400:
            error_data = data.get('error') if isinstance(data, dict) else None
            code = error_data.get('code') if isinstance(error_data, dict) else error_data
            log.warning('Xavira request failed: status=%s code=%s', response.status_code, code)
            public_code = 'provider_quota' if response.status_code in (402, 429) else 'provider_error'
            return None, ({'error': public_code, 'status': 'error'}, 429 if response.status_code == 429 else 502)
        return data, None
    except (httpx.HTTPError, ValueError) as exc:
        log.error('Xavira connection error (%s): %s', type(exc).__name__, exc)
        return None, ({'error': 'provider_unavailable', 'status': 'error'}, 502)


@app.route('/')
def index():
    return render_template('index.html', models=MODELS, default_model=DEFAULT_MODEL)


@app.route('/api/ai-star/status')
def ai_star_status():
    ready = bool(XAVIRA_API_KEY and AI_STAR_ENABLED)
    return jsonify({
        'status': 'ready' if ready else 'setup_required',
        'configured': ready,
        'daily_demo_limit': STAR_DAILY_LIMIT,
    })


@app.route('/api/ai-star/characters', methods=['POST'])
def create_ai_star():
    ip = client_ip()
    if rate_limited(ip):
        return jsonify({'error': 'rate_limited', 'status': 'error'}), 429

    data = request.get_json(silent=True) or {}
    if data.get('synthetic_adult_confirmed') is not True:
        return jsonify({'error': 'confirmation_required', 'status': 'error'}), 400

    name = str(data.get('name', '')).strip()[:40]
    model_id = data.get('model_id', 'realistic-sharp-v1')
    traits = data.get('traits') if isinstance(data.get('traits'), dict) else {}
    if model_id not in STAR_MODELS or not name:
        return jsonify({'error': 'invalid_character', 'status': 'error'}), 400
    if any(traits.get(key) not in allowed for key, allowed in STAR_TRAITS.items()):
        return jsonify({'error': 'invalid_traits', 'status': 'error'}), 400
    if XAVIRA_API_KEY and AI_STAR_ENABLED and star_daily_limited(ip):
        return jsonify({'error': 'daily_demo_limit', 'status': 'error'}), 429

    payload = {
        'name': name,
        'model_id': model_id,
        'wait': False,
        'traits': {'gender': 'female', **{key: traits[key] for key in STAR_TRAITS}},
    }
    result, error = xavira_request('POST', '/v1/characters', payload)
    if error:
        body, status_code = error
        return jsonify(body), status_code
    return jsonify({'status': 'success', **result}), 202 if result.get('status') == 'pending' else 201


@app.route('/api/ai-star/images', methods=['POST'])
def generate_ai_star_image():
    ip = client_ip()
    if rate_limited(ip):
        return jsonify({'error': 'rate_limited', 'status': 'error'}), 429

    data = request.get_json(silent=True) or {}
    character_id = data.get('character_id')
    prompt = str(data.get('prompt', '')).strip()
    if not valid_uuid(character_id) or not prompt or len(prompt) > 2000:
        return jsonify({'error': 'invalid_generation', 'status': 'error'}), 400
    if BLOCKED_STAR_TERMS.search(prompt):
        return jsonify({'error': 'prohibited_content', 'status': 'error'}), 400
    if XAVIRA_API_KEY and AI_STAR_ENABLED and star_daily_limited(ip):
        return jsonify({'error': 'daily_demo_limit', 'status': 'error'}), 429

    result, error = xavira_request('POST', '/v1/images:generate', {
        'character_id': character_id,
        'prompt': prompt,
        'resolution': 'hd_portrait',
    })
    if error:
        body, status_code = error
        return jsonify(body), status_code
    return jsonify({'status': 'success', **result}), 202 if result.get('status') == 'pending' else 201


@app.route('/api/ai-star/generations/<generation_id>')
def ai_star_generation(generation_id):
    if not valid_uuid(generation_id):
        return jsonify({'error': 'invalid_generation', 'status': 'error'}), 400
    result, error = xavira_request('GET', f'/v1/generations/{generation_id}')
    if error:
        body, status_code = error
        return jsonify(body), status_code
    return jsonify({'status': 'success', **result})


@app.route('/api/chat', methods=['POST'])
def chat():
    ip = client_ip()
    if rate_limited(ip):
        return jsonify({'error': 'rate_limited', 'status': 'error'}), 429

    data = request.get_json(silent=True) or {}
    user_message = data.get('message')
    image = data.get('image')
    if image is not None:
        if (not isinstance(image, str) or len(image) > MAX_IMAGE_CHARS
                or not IMAGE_DATA_URL.fullmatch(image)):
            return jsonify({'error': 'bad_image', 'status': 'error'}), 400
        if not isinstance(user_message, str) or not user_message.strip():
            user_message = 'נתח את התמונה הזאת.'
    if not isinstance(user_message, str) or not user_message.strip():
        return jsonify({'error': 'No message provided', 'status': 'error'}), 400
    if len(user_message) > MAX_MESSAGE_CHARS:
        return jsonify({'error': 'message_too_long', 'status': 'error'}), 400

    model = data.get('model')
    if model not in MODELS:
        model = DEFAULT_MODEL

    messages = [{"role": "system", "content": OREN_SYSTEM_PROMPT}]
    messages += clean_history(data.get('history'))
    if image:
        model = VISION_MODEL
        messages.append({"role": "user", "content": [
            {"type": "text", "text": user_message},
            {"type": "image_url", "image_url": {"url": image}},
        ]})
    else:
        messages.append({"role": "user", "content": user_message})

    # Without reasoning the vision model invents details in images
    extra = {}
    if model == VISION_MODEL:
        extra = {'reasoning_effort': 'default', 'reasoning_format': 'hidden'}
        messages[0]['content'] += 'ענה בתמציתיות, עד כ-120 מילים אלא אם ביקשו פירוט, ותאר רק מה שאתה באמת רואה.\n'

    try:
        response = client.chat.completions.create(
            model=model,
            messages=messages,
            temperature=0.2 if image else 0.7,
            # Free tier caps this model at 1000 output tokens per minute
            max_tokens=900 if model == VISION_MODEL else 4096,
            extra_body=extra
        )
        return jsonify({
            'response': response.choices[0].message.content,
            'status': 'success'
        })
    except Exception as e:
        # Log details server-side only; never leak them to the client
        log.error("Groq error (%s): %s", type(e).__name__, e)
        error_str = str(e).lower()
        if 'quota' in error_str or 'rate_limit' in error_str or '429' in error_str or 'too many' in error_str:
            return jsonify({'error': 'quota_exceeded', 'status': 'error'}), 429
        return jsonify({'error': 'server_error', 'status': 'error'}), 500


@app.route('/api/clear', methods=['POST'])
def clear_chat():
    """History lives in the browser; nothing to clear server-side."""
    return jsonify({'status': 'cleared'})


if __name__ == '__main__':
    port = int(os.getenv('PORT', '5000'))
    debug = os.getenv('FLASK_DEBUG', '0') == '1'
    print(f"OREN AI Chat running at http://localhost:{port}")
    app.run(debug=debug, port=port, threaded=True)
