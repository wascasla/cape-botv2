(function() {
  // Prevent duplicate instantiation
  if (window.CapeBotWidgetInitialized) return;
  window.CapeBotWidgetInitialized = true;

  // Find script element configuration tags
  const currentScript = document.currentScript || (() => {
    const scripts = document.getElementsByTagName('script');
    return scripts[scripts.length - 1];
  })();

  // Parse customization options
  const currentScriptSrc = currentScript ? currentScript.src : '';
  let defaultApiUrl = 'http://localhost:3001';
  if (currentScriptSrc) {
    try {
      defaultApiUrl = new URL(currentScriptSrc).origin;
    } catch (e) {
      console.warn('Failed to parse script origin, falling back to default API url');
    }
  }
  const apiUrl = currentScript.getAttribute('data-api') || defaultApiUrl;
  const themeColor = currentScript.getAttribute('data-color') || '#0ea5e9'; // standard Sky Blue
  const chatTitle = currentScript.getAttribute('data-title') || 'Asistente Catamarca';
  const welcomeMsg = currentScript.getAttribute('data-welcome') || '¡Hola! Soy tu asistente Cape-Bot. ¿En qué puedo ayudarte hoy sobre la información oficial cargada?';

  // Inject Stylesheet dynamically
  const styleLink = document.createElement('link');
  styleLink.rel = 'stylesheet';
  styleLink.href = `${apiUrl}/widget/chat-widget.css`;
  document.head.appendChild(styleLink);

  // Generate DOM Structure
  const widgetContainer = document.createElement('div');
  widgetContainer.id = 'cape-bot-widget-container';
  
  // Custom theme colors via CSS variables injected directly to node
  widgetContainer.style.setProperty('--cb-primary-color', themeColor);
  
  widgetContainer.innerHTML = `
    <!-- Floating Bubble Button -->
    <div id="cb-chat-bubble" class="cb-bounce-in">
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
      </svg>
      <span class="cb-unread-dot"></span>
    </div>

    <!-- Chat Console Panel -->
    <div id="cb-chat-panel" class="cb-hidden">
      <!-- Header -->
      <div id="cb-chat-header">
        <div class="cb-header-branding">
          <div class="cb-brand-avatar">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M12 2a10 10 0 0 1 10 10c0 5.523-4.477 10-10 10S2 17.523 2 12c0-2.4 1-4.6 2.68-6.13L12 14"></path>
              <path d="M12 2v12"></path>
            </svg>
          </div>
          <div class="cb-brand-info">
            <div class="cb-brand-title">${chatTitle}</div>
            <div class="cb-brand-status">🟢 En línea • Conectado</div>
          </div>
        </div>
        <div id="cb-chat-close">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
        </div>
      </div>

      <!-- Messages Stream -->
      <div id="cb-chat-messages">
        <div class="cb-message cb-bot cb-message-appear">
          <div class="cb-message-text">${welcomeMsg}</div>
          <div class="cb-message-time">${getFormattedTime()}</div>
        </div>
      </div>

      <!-- User Input Panel -->
      <form id="cb-chat-input-area">
        <input type="text" id="cb-chat-input-field" placeholder="Hazme una pregunta..." autocomplete="off" required />
        <button type="submit" id="cb-chat-send-btn">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
            <line x1="22" y1="2" x2="11" y2="13"></line>
            <polygon points="22 2 15 22 11 13 2 9 22 2"></polygon>
          </svg>
        </button>
      </form>
    </div>
  `;

  document.body.appendChild(widgetContainer);

  // DOM Elements
  const chatBubble = document.getElementById('cb-chat-bubble');
  const chatPanel = document.getElementById('cb-chat-panel');
  const chatClose = document.getElementById('cb-chat-close');
  const chatForm = document.getElementById('cb-chat-input-area');
  const chatInput = document.getElementById('cb-chat-input-field');
  const chatMessages = document.getElementById('cb-chat-messages');

  // Time Utility
  function getFormattedTime() {
    const d = new Date();
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  // Toggle Widget Panel
  chatBubble.addEventListener('click', () => {
    chatPanel.classList.toggle('cb-hidden');
    const isVisible = !chatPanel.classList.contains('cb-hidden');
    if (isVisible) {
      chatPanel.classList.add('cb-slide-up');
      chatInput.focus();
      // Hide unread notification
      document.querySelector('.cb-unread-dot').style.display = 'none';
      scrollChatToBottom();
    } else {
      chatPanel.classList.remove('cb-slide-up');
    }
  });

  chatClose.addEventListener('click', (e) => {
    e.stopPropagation();
    chatPanel.classList.add('cb-hidden');
    chatPanel.classList.remove('cb-slide-up');
  });

  // Scroll messages to bottom
  function scrollChatToBottom() {
    chatMessages.scrollTop = chatMessages.scrollHeight;
  }

  // Append a message to the stream
  function appendMessage(text, sender = 'user', isHtml = false) {
    const messageNode = document.createElement('div');
    messageNode.className = `cb-message cb-${sender} cb-message-appear`;
    
    // Quick, clean formatting for markdown links and paragraphs in HTML mode
    let formattedText = text;
    if (isHtml) {
      // convert simple bullet lists
      formattedText = formattedText.replace(/^- (.*)$/gmi, '• $1');
      // convert linebreaks to br
      formattedText = formattedText.replace(/\n/g, '<br>');
    }

    messageNode.innerHTML = `
      <div class="cb-message-text">${isHtml ? formattedText : escapeHTML(formattedText)}</div>
      <div class="cb-message-time">${getFormattedTime()}</div>
    `;

    chatMessages.appendChild(messageNode);
    scrollChatToBottom();
    return messageNode;
  }

  // Escaping user raw outputs
  function escapeHTML(str) {
    return str.replace(/[&<>'"]/g, 
      tag => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag] || tag)
    );
  }

  // Append Citations Drawer
  function appendCitations(sources) {
    if (!sources || sources.length === 0) return;
    
    const citationNode = document.createElement('div');
    citationNode.className = 'cb-citations-container cb-message-appear';
    
    let citationsHtml = '<span class="cb-citation-label">Fuentes:</span> ';
    sources.forEach((s, idx) => {
      // Cut standard base domain for readability
      const label = s.title.replace('www.', '').substring(0, 18);
      citationsHtml += `
        <a href="${s.url}" target="_blank" class="cb-citation-badge" title="${s.url}">
          📄 ${label}${s.url.includes('http') ? '' : ''}
        </a>
      `;
    });
    
    citationNode.innerHTML = citationsHtml;
    chatMessages.appendChild(citationNode);
    scrollChatToBottom();
  }

  // Append standard typing loader
  function appendTypingIndicator() {
    const typingNode = document.createElement('div');
    typingNode.id = 'cb-typing-indicator';
    typingNode.className = 'cb-message cb-bot cb-message-appear';
    typingNode.innerHTML = `
      <div class="cb-typing-dots">
        <span></span>
        <span></span>
        <span></span>
      </div>
    `;
    chatMessages.appendChild(typingNode);
    scrollChatToBottom();
    return typingNode;
  }

  function removeTypingIndicator() {
    const indicator = document.getElementById('cb-typing-indicator');
    if (indicator) {
      indicator.remove();
    }
  }

  // Submit chat prompt to backend API
  chatForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const question = chatInput.value.trim();
    if (!question) return;

    // Send user message
    appendMessage(question, 'user');
    chatInput.value = '';

    // Show AI typing loader
    appendTypingIndicator();

    try {
      const response = await fetch(`${apiUrl}/api/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ question })
      });

      const resData = await response.json();
      removeTypingIndicator();

      if (resData.success && resData.data) {
        const { answer, sources } = resData.data;
        // Append bot reply
        appendMessage(answer, 'bot', true);
        // Append source links if any matched
        appendCitations(sources);
      } else {
        appendMessage('Lo siento, ocurrió un error al consultar mi base de datos. Por favor reintenta más tarde.', 'bot');
      }
    } catch (err) {
      console.error('Widget query failure:', err);
      removeTypingIndicator();
      appendMessage('No he podido conectar con el servidor de chat. Asegúrate de que el backend está corriendo.', 'bot');
    }
  });
})();
