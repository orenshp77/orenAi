/**
 * OREN AI Chat - JavaScript
 * Created by Maor Shpiezer
 */

// DOM Elements
const chatMessages = document.getElementById('chatMessages');
const welcomeSection = document.getElementById('welcomeSection');
const userInput = document.getElementById('userInput');
const sendBtn = document.getElementById('sendBtn');
const newChatBtn = document.getElementById('newChatBtn');
const themeBtn = document.getElementById('themeBtn');
const loadingOverlay = document.getElementById('loadingOverlay');
const particles = document.getElementById('particles');
const srAnnouncements = document.getElementById('srAnnouncements');

// Announce to screen readers
function announceToSR(message) {
    if (srAnnouncements) {
        srAnnouncements.textContent = message;
        // Clear after announcement
        setTimeout(() => {
            srAnnouncements.textContent = '';
        }, 1000);
    }
}

// State
let history = []; // conversation history sent to the server
const modelSelect = document.getElementById('modelSelect');
let isProcessing = false;
let currentSlide = 0;
let isLandscapeTheme = true; // Default to landscape
// Removed cooldown timer - no longer needed

// Initialize background slideshow - changes every 30 seconds
function initSlideshow() {
    const slides = document.querySelectorAll('.slide');
    if (slides.length === 0) return;

    // Set first slide as active
    slides[0].classList.add('active');

    setInterval(() => {
        slides[currentSlide].classList.remove('active');
        currentSlide = (currentSlide + 1) % slides.length;
        slides[currentSlide].classList.add('active');
    }, 30000); // 30 seconds
}

// Toggle between purple gradient and landscape themes
function toggleTheme() {
    isLandscapeTheme = !isLandscapeTheme;

    if (isLandscapeTheme) {
        document.body.classList.add('theme-landscape');
        themeBtn.classList.add('theme-active');
        themeBtn.title = 'הצג רקע סגול';
        themeBtn.setAttribute('aria-checked', 'true');
        themeBtn.setAttribute('aria-label', 'רקע נופים פעיל - לחץ להחלפה לרקע סגול');
        // Change icon to moon/landscape
        themeBtn.innerHTML = `
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>
            </svg>
        `;
    } else {
        document.body.classList.remove('theme-landscape');
        themeBtn.classList.remove('theme-active');
        themeBtn.title = 'הצג נופים';
        themeBtn.setAttribute('aria-checked', 'false');
        themeBtn.setAttribute('aria-label', 'רקע סגול פעיל - לחץ להחלפה לרקע נופים');
        // Change icon back to sun
        themeBtn.innerHTML = `
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                <circle cx="12" cy="12" r="5"/>
                <path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/>
            </svg>
        `;
    }

    // Save preference to localStorage
    localStorage.setItem('orenTheme', isLandscapeTheme ? 'landscape' : 'purple');
}

// Load saved theme preference (default is landscape)
function loadThemePreference() {
    const savedTheme = localStorage.getItem('orenTheme');
    // Default to landscape, only switch if explicitly saved as purple
    if (savedTheme === 'purple') {
        isLandscapeTheme = true; // Will be toggled to false
        toggleTheme();
    } else {
        // Apply landscape theme by default
        document.body.classList.add('theme-landscape');
        themeBtn.classList.add('theme-active');
        themeBtn.title = 'הצג רקע סגול';
        themeBtn.innerHTML = `
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>
            </svg>
        `;
    }
}

// Initialize particles
function initParticles() {
    const particleCount = window.innerWidth < 768 ? 30 : 50;

    for (let i = 0; i < particleCount; i++) {
        const particle = document.createElement('div');
        particle.className = 'particle';
        particle.style.left = Math.random() * 100 + '%';
        particle.style.animationDelay = Math.random() * 20 + 's';
        particle.style.animationDuration = (15 + Math.random() * 10) + 's';
        particle.style.width = (2 + Math.random() * 4) + 'px';
        particle.style.height = particle.style.width;
        particles.appendChild(particle);
    }
}

// Auto-resize textarea (ChatGPT style)
function autoResize() {
    userInput.style.height = 'auto';
    const maxHeight = 200;
    const newHeight = Math.min(userInput.scrollHeight, maxHeight);
    userInput.style.height = newHeight + 'px';

    // Show scrollbar only when content exceeds max height
    if (userInput.scrollHeight > maxHeight) {
        userInput.style.overflowY = 'auto';
    } else {
        userInput.style.overflowY = 'hidden';
    }
}

// ---- Image attachment ----
let pendingImage = null; // data URL waiting to be sent
const attachBtn = document.getElementById('attachBtn');
const imageInput = document.getElementById('imageInput');
const imagePreview = document.getElementById('imagePreview');
const previewImg = document.getElementById('previewImg');
const removeImageBtn = document.getElementById('removeImageBtn');

// Downscale to max 1600px and re-encode as JPEG so uploads stay small
function loadImageFile(file) {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
        const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff'; // transparent areas would otherwise turn black
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        setPendingImage(canvas.toDataURL('image/jpeg', 0.85));
        announceToSR('תמונה צורפה');
        userInput.focus();
    };
    img.onerror = () => {
        URL.revokeObjectURL(url);
        addMessage('לא הצלחתי לקרוא את התמונה. נסה קובץ JPG או PNG.', false);
    };
    img.src = url;
}

function setPendingImage(dataUrl) {
    pendingImage = dataUrl;
    imagePreview.hidden = !dataUrl;
    if (dataUrl) {
        previewImg.src = dataUrl;
    } else {
        previewImg.removeAttribute('src');
    }
    updateSendButton();
}

function firstImage(fileList) {
    return Array.from(fileList || []).find(f => f.type.startsWith('image/'));
}

function initImageInput() {
    attachBtn.addEventListener('click', () => imageInput.click());
    imageInput.addEventListener('change', () => {
        const file = firstImage(imageInput.files);
        if (file) loadImageFile(file);
        imageInput.value = '';
    });
    removeImageBtn.addEventListener('click', () => setPendingImage(null));

    // Ctrl+V anywhere on the page
    document.addEventListener('paste', (e) => {
        const file = firstImage(e.clipboardData && e.clipboardData.files);
        if (file) {
            e.preventDefault();
            loadImageFile(file);
        }
    });

    // Drag & drop
    document.addEventListener('dragover', (e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault();
    });
    document.addEventListener('drop', (e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        const file = firstImage(e.dataTransfer.files);
        if (file) loadImageFile(file);
    });
}

// Update send button state
function updateSendButton() {
    const isDisabled = (userInput.value.trim() === '' && !pendingImage) || isProcessing;
    sendBtn.disabled = isDisabled;
    sendBtn.setAttribute('aria-disabled', isDisabled ? 'true' : 'false');
}

// Hide welcome section
function hideWelcome() {
    const welcome = document.getElementById('welcomeSection');
    if (welcome) {
        welcome.style.opacity = '0';
        welcome.style.transform = 'translateY(-20px)';
        setTimeout(() => {
            welcome.style.display = 'none';
        }, 300);
    }
}

// Show welcome section
function showWelcome() {
    const welcome = document.getElementById('welcomeSection');
    if (welcome) {
        welcome.style.display = 'flex';
        setTimeout(() => {
            welcome.style.opacity = '1';
            welcome.style.transform = 'translateY(0)';
        }, 10);
    }
}

// Add message to chat
function addMessage(content, isUser = false, isTyping = false) {
    const messageDiv = document.createElement('div');
    messageDiv.className = `message ${isUser ? 'user' : 'assistant'}`;
    messageDiv.setAttribute('role', 'article');
    messageDiv.setAttribute('aria-label', isUser ? 'הודעה שלך' : 'תשובת אורן');

    const avatar = document.createElement('div');
    avatar.className = 'message-avatar';
    avatar.setAttribute('aria-hidden', 'true');
    if (isUser) {
        avatar.textContent = '\uD83D\uDC64';
    } else {
        avatar.innerHTML = `
            <div class="mini-oren-logo">
                <div class="mini-orbit-ring">
                    <div class="mini-particle"></div>
                    <div class="mini-particle"></div>
                    <div class="mini-particle"></div>
                </div>
                <span class="mini-center">O</span>
            </div>
        `;
    }

    const contentDiv = document.createElement('div');
    contentDiv.className = 'message-content';

    if (isTyping) {
        contentDiv.innerHTML = `
            <div class="typing-indicator" role="status" aria-label="אורן מקליד">
                <div class="typing-dot"></div>
                <div class="typing-dot"></div>
                <div class="typing-dot"></div>
            </div>
        `;
        messageDiv.id = 'typingMessage';
        messageDiv.setAttribute('aria-busy', 'true');
    } else {
        contentDiv.innerHTML = formatMessage(content);
    }

    messageDiv.appendChild(avatar);
    messageDiv.appendChild(contentDiv);
    chatMessages.appendChild(messageDiv);

    // For user messages - scroll to bottom, for AI responses - scroll to message top
    if (isUser || isTyping) {
        scrollToBottom();
    } else {
        // AI response - scroll to show the beginning of the message
        scrollToMessageTop(messageDiv);
    }

    return messageDiv;
}

// Remove typing indicator
function removeTypingIndicator() {
    const typingMessage = document.getElementById('typingMessage');
    if (typingMessage) {
        typingMessage.remove();
    }
}

// Inline formatting (input is already HTML-escaped)
function inlineFormat(t) {
    return t.replace(/`([^`]+)`/g, '<code>$1</code>')
            .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
            .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
}

// Format message with markdown support: code blocks, headings, lists, tables
function formatMessage(text) {
    if (!text) return '<p></p>';

    // Pull out code blocks first so they are not touched by other rules
    const blocks = [];
    text = text.replace(/```(\w*)\n?([\s\S]*?)```/g, (_, lang, code) => {
        const esc = code.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        blocks.push(`<pre><code class="language-${lang}">${esc}</code></pre>`);
        return `\u0000${blocks.length - 1}\u0000`;
    });

    text = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    const lines = text.split('\n');
    const out = [];
    let i = 0;
    const isRow = l => /^\s*\|.*\|\s*$/.test(l);
    const isSep = l => /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(l) && l.includes('-');
    const cells = l => l.trim().replace(/^\||\|$/g, '').split('|').map(c => inlineFormat(c.trim()));

    while (i < lines.length) {
        const line = lines[i];

        if (isRow(line) && i + 1 < lines.length && isSep(lines[i + 1])) {
            const head = cells(line);
            i += 2;
            const rows = [];
            while (i < lines.length && isRow(lines[i])) { rows.push(cells(lines[i])); i++; }
            out.push('<div class="table-wrap"><table><thead><tr>' +
                head.map(c => `<th>${c}</th>`).join('') + '</tr></thead><tbody>' +
                rows.map(r => '<tr>' + r.map(c => `<td>${c}</td>`).join('') + '</tr>').join('') +
                '</tbody></table></div>');
            continue;
        }

        const h = line.match(/^(#{1,4})\s+(.*)$/);
        if (h) { out.push(`<h4>${inlineFormat(h[2])}</h4>`); i++; continue; }

        if (/^\s*[-*•]\s+/.test(line)) {
            const items = [];
            while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
                items.push(`<li>${inlineFormat(lines[i].replace(/^\s*[-*•]\s+/, ''))}</li>`); i++;
            }
            out.push(`<ul>${items.join('')}</ul>`);
            continue;
        }

        if (/^\s*\d+[.)]\s+/.test(line)) {
            const items = [];
            while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
                items.push(`<li>${inlineFormat(lines[i].replace(/^\s*\d+[.)]\s+/, ''))}</li>`); i++;
            }
            out.push(`<ol>${items.join('')}</ol>`);
            continue;
        }

        if (line.trim() === '') { i++; continue; }

        if (/^\u0000\d+\u0000$/.test(line.trim())) { out.push(line.trim()); i++; continue; }

        // Paragraph: consecutive plain lines
        const para = [];
        while (i < lines.length && lines[i].trim() !== '' && !isRow(lines[i]) &&
               !/^\u0000\d+\u0000$/.test(lines[i].trim()) &&
               !/^(#{1,4})\s+/.test(lines[i]) && !/^\s*([-*•]|\d+[.)])\s+/.test(lines[i])) {
            para.push(inlineFormat(lines[i])); i++;
        }
        out.push(`<p>${para.join('<br>')}</p>`);
    }

    return out.join('').replace(/\u0000(\d+)\u0000/g, (_, n) => blocks[+n]);
}

// Scroll chat to bottom
function scrollToBottom() {
    chatMessages.scrollTop = chatMessages.scrollHeight;
}


// Scroll to show both question and answer (for AI responses)
function scrollToMessageTop(messageElement) {
    if (messageElement) {
        // Use setTimeout to ensure DOM is fully rendered
        setTimeout(() => {
            // Find the previous message (user's question)
            const previousMessage = messageElement.previousElementSibling;

            // If there's a previous message (the question), scroll to it
            // This way both question and answer will be visible
            if (previousMessage && previousMessage.classList.contains('message')) {
                previousMessage.scrollIntoView({
                    behavior: 'smooth',
                    block: 'start'
                });
            } else {
                // Fallback to scrolling to the AI message itself
                messageElement.scrollIntoView({
                    behavior: 'smooth',
                    block: 'start'
                });
            }
        }, 100);
    }
}

// Send message - using non-streaming endpoint for reliability
async function sendMessage() {
    const message = userInput.value.trim();
    const image = pendingImage;

    if ((!message && !image) || isProcessing) return;

    // Hide welcome and add user message
    hideWelcome();
    const userMessage = addMessage(message, true);
    if (image) {
        const content = userMessage.querySelector('.message-content');
        if (!message) content.innerHTML = '';
        const img = document.createElement('img');
        img.src = image;
        img.alt = 'תמונה שצורפה';
        img.className = 'message-image';
        img.onload = scrollToBottom;
        content.prepend(img);
    }

    // Clear input
    userInput.value = '';
    setPendingImage(null);
    autoResize();

    // Show typing indicator
    isProcessing = true;
    addMessage('', false, true);
    announceToSR('אורן מעבד את הבקשה שלך');

    try {
        // Use regular endpoint (more reliable)
        const response = await fetch('/api/chat', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                message: message,
                image: image || undefined,
                history: history,
                model: modelSelect ? modelSelect.value : undefined
            })
        });

        const data = await response.json();

        // Remove typing indicator
        removeTypingIndicator();

        if (data.status === 'success' && data.response) {
            // Images are not re-sent; the assistant's answer keeps the context
            history.push({ role: 'user', content: image ? `[צורפה תמונה] ${message}`.trim() : message });
            history.push({ role: 'assistant', content: data.response });
            history = history.slice(-20);
            addMessage(data.response, false);
            announceToSR('אורן ענה לשאלה שלך');
        } else if (data.error) {
            console.error('API Error:', data.error);
            const msgs = {
                rate_limited: 'שלחת יותר מדי הודעות. חכה רגע ונסה שוב.',
                message_too_long: 'ההודעה ארוכה מדי. נסה לקצר אותה.',
                bad_image: 'לא הצלחתי לקבל את התמונה. נסה תמונה אחרת.',
                quota_exceeded: 'המכסה הנוכחית הסתיימה. נסה שוב מאוחר יותר.'
            };
            addMessage(msgs[data.error] || 'אופס! משהו השתבש. נסה שוב בבקשה.', false);
            announceToSR('אירעה שגיאה');
        } else {
            addMessage('מצטער, לא קיבלתי תשובה. נסה שוב.', false);
            announceToSR('לא התקבלה תשובה');
        }

    } catch (error) {
        console.error('Error:', error);
        removeTypingIndicator();
        addMessage('מצטער, אירעה שגיאה בחיבור. אנא נסה שוב.', false);
        announceToSR('אירעה שגיאה בחיבור');
    } finally {
        isProcessing = false;
        updateSendButton();
    }
}

// New chat
async function newChat() {
    // Clear UI
    chatMessages.innerHTML = '';

    // Show welcome
    const welcomeHTML = `
        <div class="welcome-section" id="welcomeSection" role="region" aria-labelledby="welcomeTitle">
            <div class="oren-logo-container" aria-hidden="true">
                <div class="oren-orbit-ring">
                    <div class="oren-particle"></div>
                    <div class="oren-particle"></div>
                    <div class="oren-particle"></div>
                </div>
                <div class="oren-center">O</div>
            </div>
            <h2 class="welcome-title" id="welcomeTitle">
                <span class="greeting-text">נעים מאוד!</span>
                <span class="name-text">קוראים לי <span class="highlight"><bdi>OREN AI</bdi></span></span>
            </h2>
            <p class="welcome-subtitle">איך אוכל לעזור לך היום?</p>
        </div>
    `;

    chatMessages.innerHTML = welcomeHTML;
    announceToSR('שיחה חדשה נפתחה');

    // Notify server (history is kept in the browser)
    try {
        await fetch('/api/clear', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: '{}'
        });
    } catch (error) {
        console.error('Error clearing session:', error);
    }

    history = [];
    setPendingImage(null);
}

// ---- AI Star Studio ----
const starLaunchBtn = document.getElementById('starLaunchBtn');
const starOverlay = document.getElementById('starOverlay');
const starCloseBtn = document.getElementById('starCloseBtn');
const starCharacterForm = document.getElementById('starCharacterForm');
const starSetupNotice = document.getElementById('starSetupNotice');
const starSetupText = document.getElementById('starSetupText');
const createStarBtn = document.getElementById('createStarBtn');
const generateStarBtn = document.getElementById('generateStarBtn');
const starEmpty = document.getElementById('starEmpty');
const starCreated = document.getElementById('starCreated');
const starImage = document.getElementById('starImage');
const starPrompt = document.getElementById('starPrompt');
const starToast = document.getElementById('starToast');
let starProviderConfigured = false;
let starActiveCharacter = null;
let starToastTimer = null;

function showStarToast(message, success = false) {
    clearTimeout(starToastTimer);
    starToast.textContent = message;
    starToast.classList.toggle('success', success);
    starToast.hidden = false;
    starToastTimer = setTimeout(() => { starToast.hidden = true; }, 5000);
}

function starErrorMessage(code) {
    const messages = {
        provider_not_configured: 'מנוע התמונות עדיין לא חובר. יש להגדיר XAVIRA_API_KEY ב-Render.',
        provider_quota: 'אין מספיק קרדיטים אצל ספק התמונות או שהמכסה הסתיימה.',
        provider_unavailable: 'מנוע התמונות אינו זמין כרגע. נסה שוב בעוד רגע.',
        provider_error: 'הספק לא הצליח לבצע את הפעולה. בדוק את החשבון והמפתח.',
        confirmation_required: 'צריך לאשר שמדובר בדמות סינתטית בגירה.',
        prohibited_content: 'הבקשה כוללת תוכן שאסור במערכת.',
        daily_demo_limit: 'הגעת למכסת ההדגמה היומית. המכסה מתחדשת בתוך 24 שעות.',
        rate_limited: 'בוצעו יותר מדי פעולות. המתן דקה ונסה שוב.',
        invalid_character: 'בדוק את שם הדמות והבחירות.',
        invalid_generation: 'כתוב תיאור תקין לסצנה.'
    };
    return messages[code] || 'הפעולה נכשלה. נסה שוב.';
}

async function starApi(path, options = {}) {
    const response = await fetch(path, options);
    let data;
    try { data = await response.json(); } catch (_) { data = {}; }
    if (!response.ok) throw new Error(data.error || 'provider_error');
    return data;
}

async function checkStarProvider() {
    try {
        const data = await starApi('/api/ai-star/status');
        starProviderConfigured = Boolean(data.configured);
        starSetupNotice.classList.toggle('ready', starProviderConfigured);
        starSetupNotice.classList.toggle('error', !starProviderConfigured);
        starSetupText.textContent = starProviderConfigured
            ? `מנוע התמונות מחובר · עד ${data.daily_demo_limit} פעולות הדגמה ביום`
            : 'הסטודיו מוכן — יש להוסיף XAVIRA_API_KEY ולהפעיל AI_STAR_ENABLED ב-Render';
        createStarBtn.disabled = !starProviderConfigured;
    } catch (_) {
        starSetupNotice.classList.add('error');
        starSetupText.textContent = 'לא ניתן לבדוק כרגע את החיבור למנוע התמונות';
        createStarBtn.disabled = true;
    }
}

function openStarStudio() {
    starOverlay.hidden = false;
    document.body.classList.add('star-modal-open');
    checkStarProvider();
    setTimeout(() => starCloseBtn.focus(), 0);
}

function closeStarStudio() {
    starOverlay.hidden = true;
    document.body.classList.remove('star-modal-open');
    starLaunchBtn.focus();
}

function renderStarCharacter(characterId, imageUrl) {
    starActiveCharacter = { character_id: characterId, avatar_url: imageUrl };
    localStorage.setItem('orenAiStarCharacter', JSON.stringify(starActiveCharacter));
    starImage.src = imageUrl;
    starEmpty.hidden = true;
    starCreated.hidden = false;
}

async function pollStarGeneration(generationId, onCompleted) {
    for (let attempt = 0; attempt < 75; attempt += 1) {
        await new Promise(resolve => setTimeout(resolve, 1500));
        const generation = await starApi(`/api/ai-star/generations/${encodeURIComponent(generationId)}`);
        if (generation.status === 'completed' && generation.output_url) {
            onCompleted(generation.output_url);
            return;
        }
        if (['failed', 'cancelled', 'timed_out'].includes(generation.status)) {
            throw new Error('provider_error');
        }
    }
    throw new Error('provider_unavailable');
}

async function createStarCharacter(event) {
    event.preventDefault();
    if (!starProviderConfigured) {
        showStarToast(starErrorMessage('provider_not_configured'));
        return;
    }
    if (!document.getElementById('starConsent').checked) {
        showStarToast(starErrorMessage('confirmation_required'));
        return;
    }

    createStarBtn.disabled = true;
    createStarBtn.textContent = 'יוצר את הדמות…';
    try {
        const payload = {
            synthetic_adult_confirmed: true,
            name: document.getElementById('starName').value.trim(),
            model_id: document.getElementById('starModel').value,
            traits: {
                ageRange: document.getElementById('starAge').value,
                ethnicity: document.getElementById('starEthnicity').value,
                build: document.getElementById('starBuild').value,
                hairLength: document.getElementById('starHairLength').value,
                hairColor: document.getElementById('starHairColor').value,
                breastSize: document.getElementById('starBreastSize').value
            }
        };
        const character = await starApi('/api/ai-star/characters', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        if (character.avatar_url) {
            renderStarCharacter(character.character_id, character.avatar_url);
        } else if (character.generation_id) {
            await pollStarGeneration(character.generation_id, imageUrl => {
                renderStarCharacter(character.character_id, imageUrl);
            });
        } else {
            throw new Error('provider_error');
        }
        showStarToast('הדמות נוצרה בהצלחה', true);
    } catch (error) {
        showStarToast(starErrorMessage(error.message));
    } finally {
        createStarBtn.disabled = !starProviderConfigured;
        createStarBtn.textContent = 'צור את הדמות';
    }
}

async function generateStarImage() {
    const prompt = starPrompt.value.trim();
    if (!starActiveCharacter || !prompt) {
        showStarToast('בחר דמות וכתוב תיאור לסצנה.');
        return;
    }
    generateStarBtn.disabled = true;
    generateStarBtn.textContent = 'יוצר תמונה…';
    try {
        const generation = await starApi('/api/ai-star/images', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                character_id: starActiveCharacter.character_id,
                prompt
            })
        });
        if (generation.output_url) {
            renderStarCharacter(starActiveCharacter.character_id, generation.output_url);
        } else if (generation.generation_id) {
            await pollStarGeneration(generation.generation_id, imageUrl => {
                renderStarCharacter(starActiveCharacter.character_id, imageUrl);
            });
        } else {
            throw new Error('provider_error');
        }
        showStarToast('התמונה החדשה מוכנה', true);
    } catch (error) {
        showStarToast(starErrorMessage(error.message));
    } finally {
        generateStarBtn.disabled = false;
        generateStarBtn.textContent = 'צור תמונה חדשה';
    }
}

function initStarStudio() {
    if (!starLaunchBtn) return;
    starLaunchBtn.addEventListener('click', openStarStudio);
    starCloseBtn.addEventListener('click', closeStarStudio);
    starOverlay.addEventListener('click', event => {
        if (event.target === starOverlay) closeStarStudio();
    });
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && !starOverlay.hidden) closeStarStudio();
    });
    starCharacterForm.addEventListener('submit', createStarCharacter);
    generateStarBtn.addEventListener('click', generateStarImage);
    document.getElementById('starChips').addEventListener('click', event => {
        const button = event.target.closest('button[data-prompt]');
        if (button) starPrompt.value = button.dataset.prompt;
    });

    try {
        const saved = JSON.parse(localStorage.getItem('orenAiStarCharacter'));
        if (saved && saved.character_id && saved.avatar_url) {
            renderStarCharacter(saved.character_id, saved.avatar_url);
        }
    } catch (_) {
        localStorage.removeItem('orenAiStarCharacter');
    }
}

// Event Listeners
document.addEventListener('DOMContentLoaded', () => {
    // Initialize slideshow
    initSlideshow();

    // Initialize particles
    initParticles();

    // Load saved theme preference
    loadThemePreference();

    initImageInput();
    initStarStudio();

    // Input events
    userInput.addEventListener('input', () => {
        autoResize();
        updateSendButton();
    });

    userInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            sendMessage();
        }
    });

    // Button events
    sendBtn.addEventListener('click', sendMessage);
    newChatBtn.addEventListener('click', newChat);
    themeBtn.addEventListener('click', toggleTheme);

    // Focus input
    userInput.focus();
});

// Add some visual effects on scroll
let lastScrollTop = 0;
chatMessages.addEventListener('scroll', () => {
    const scrollTop = chatMessages.scrollTop;
    const header = document.querySelector('.header');

    if (scrollTop > lastScrollTop && scrollTop > 50) {
        header.style.transform = 'translateY(-100%)';
    } else {
        header.style.transform = 'translateY(0)';
    }

    lastScrollTop = scrollTop;
});

// Visibility change - reconnect if needed
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
        // Could implement reconnection logic here
    }
});

// Handle window resize for particles
let resizeTimeout;
window.addEventListener('resize', () => {
    clearTimeout(resizeTimeout);
    resizeTimeout = setTimeout(() => {
        particles.innerHTML = '';
        initParticles();
    }, 250);
});

console.log('OREN AI Chat initialized successfully!');
