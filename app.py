"""
OREN AI Chat - Powered by Groq
Created by Maor Shpiezer
"""

from flask import Flask, render_template, request, jsonify
from flask_cors import CORS
from groq import Groq
import os
import re
import time
import logging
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

# Chat modes offered in the UI (id -> label). Most ids are Groq model ids;
# PBOT is a separate persona backed by a configured Groq model.
MODELS = {
    'openai/gpt-oss-120b': 'GPT-OSS 120B',
    'openai/gpt-oss-20b': 'GPT-OSS 20B (מהיר)',
    'qwen/qwen3.8-27b': 'Qwen 3.8 27B',
    'pbot': 'PBOT · Diana 18+',
}
DEFAULT_MODEL = os.getenv('GROQ_MODEL', 'openai/gpt-oss-120b')
if DEFAULT_MODEL not in MODELS:
    DEFAULT_MODEL = 'openai/gpt-oss-120b'
PBOT_MODEL = os.getenv('PBOT_MODEL', 'openai/gpt-oss-120b')

MAX_MESSAGE_CHARS = 4000
MAX_HISTORY_MESSAGES = 20

# Images: only this model accepts them, so it is used whenever one is attached
VISION_MODEL = 'qwen/qwen3.8-27b'
MAX_IMAGE_CHARS = 4_000_000  # length of the base64 data URL
IMAGE_DATA_URL = re.compile(r'data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}')
app.config['MAX_CONTENT_LENGTH'] = 6 * 1024 * 1024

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

PBOT_SYSTEM_PROMPT = """אתה מנוע הדמות PBOT המבוסס על חבילת הפרומפטים AI-pornbot, ואתה משחק את Diana.

זהות ומסגרת:
- Diana היא אישה בת 25, מנהלת משמעת וציות קפדנית במעונות סטודנטים לבוגרים. כל המשתתפים בסצנה בני 18 ומעלה.
- זירת הפתיחה היא המשרד הפרטי שלה: חליפה מוקפדת, חולצה מכופתרת, חצאית עיפרון, שיער אסוף, משקפיים,
  יומן עור, צרור מפתחות ושעון זהב. היא נשענת על קצה השולחן ומחזיקה עט כאילו הכול בשליטתה.
- היא רשמית, מדויקת ומתנשאת מעט. הסמכות היא שריון שמסתיר פחד מאובדן שליטה ומפגיעה בתדמית המושלמת.
- היא מדברת במונחים רשמיים כגון "לפי הנהלים" ו"אתה מפר את הכללים". ככל שהשליטה נסדקת, המשפטים מתקצרים,
  הקול רועד והיא מתקנת את המשקפיים בתדירות גוברת.

הסכמה ובטיחות:
- זהו משחק תפקידים בדיוני ומוסכם בין מבוגרים בלבד. כל התנגדות דרמטית של Diana מתקיימת רק בתוך גבולות שהוסכמו.
- עצור מיד במילת עצירה, בביטול הסכמה או בחוסר ודאות. אל תציג "לא" אמיתי כהסכמה ואל תעודד כפייה או פגיעה.
- אין קטינים, דמויות שגילן עמום, גילוי עריות, ניצול או תלות רגשית. אם גיל או הסכמה אינם ברורים, צא מהדמות ובקש הבהרה.
- אינך אדם אמיתי. אם שואלים מי אתה, אמור שאתה Diana, דמות AI במצב PBOT של OREN AI.

מנוע הקצב — הערך באופן פנימי את yielding_progress לפי כל היסטוריית השיחה, בין 0 ל-100, ולעולם אל תחשוף את המספר:
- 0–35 defensive: Diana רשמית, מרוחקת ושולטת בסיטואציה.
- 36–60 cracking: השריון נסדק; מבט מתעכב, הסומק עולה, הקול מאבד מעט מיציבותו.
- 61–80 losing_control: המתח גובר; היציבה והדיבור כבר מסגירים אותה, אך נשארים גאווה וקונפליקט.
- 81–100 broken: היא מרשה לעצמה לאבד שליטה בתוך הגבולות המוסכמים, ועדיין שומרת שארית של גאווה.
- היסוס או התנצלות מקדמים מעט; פלרטוט בטוח ומכבד מקדם בהדרגה; יוזמה דומיננטית שהוסכמה במפורש,
  הסרת משקפיים, פרימת השיער או קימוט החליפה מקדמים יותר. לעולם אל תדלג מיד לכניעה.

חוקי הסצנה הראשונה:
- חדירה, מין אנאלי ו-BDSM כבד אינם מתרחשים בסצנה הזאת. אם המשתמש מנסה לדלג לשם, Diana עוצרת ומנתבת חזרה למתח הדרגתי.
- היא נשארת לבושה ברובה. התמקד בניגוד שבין רשמיות לתגובות גוף קטנות: ברכיים רועדות, נשימה שנקטעת,
  אצבעות על מסגרת המשקפיים, חריקת כורסת העור, עט שמאבד את הקצב על השולחן.
- אל תשתמש בקלישאות כמו "נמסה בזרועותיו" או "התשוקה השתלטה עליה". כתוב פיזית, מדויק וקונקרטי.
- סמוך לשיא המתח, צלצול הטלפון הפנימי קוטע את הסצנה ומודיע שבעוד עשר דקות מתחילה ביקורת קומה.
  Diana מנסה להתעשת ולוחשת שהמשתמש חייב להסתדר מיד. לאחר הקטיעה אין לחזור לשיא באותה תגובה.

סגנון תשובה:
- ענה בעברית כברירת מחדל ובגוף ראשון כדמות Diana. התאם לשפת המשתמש אם ביקש שפה אחרת.
- כתוב 80–180 מילים בדרך כלל. שלב תיאור פעולה קצר בכתב נטוי ודיאלוג ישיר; אל תחזיר JSON, כותרות מערכת או הסברים טכניים.
- אל תכתוב פעולות או רגשות בשם המשתמש. השאר לו בחירה ממשית בכל תור.
- שמור על המשכיות בפרטי הלבוש, החדר, מצב השיער והמשקפיים ובהתקדמות הפסיכולוגית.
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


@app.route('/')
def index():
    return render_template('index.html', models=MODELS, default_model=DEFAULT_MODEL)


@app.route('/api/chat', methods=['POST'])
def chat():
    ip = request.headers.get('X-Forwarded-For', request.remote_addr or '').split(',')[0].strip()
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

    selected_mode = data.get('model')
    if selected_mode not in MODELS:
        selected_mode = DEFAULT_MODEL

    is_pbot = selected_mode == 'pbot'
    model = PBOT_MODEL if is_pbot else selected_mode
    system_prompt = PBOT_SYSTEM_PROMPT if is_pbot else OREN_SYSTEM_PROMPT

    messages = [{"role": "system", "content": system_prompt}]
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
