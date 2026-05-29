import React, { useState, useEffect, useRef, useCallback } from 'react';
import { 
  MessageSquare, 
  Database, 
  Code, 
  Terminal, 
  Settings, 
  Globe, 
  FileText, 
  Plus, 
  Trash2, 
  RefreshCw, 
  Upload, 
  Check, 
  Copy, 
  HelpCircle, 
  AlertTriangle,
  ArrowRight,
  Shield,
  Layers,
  Sparkles,
  Send,
  X,
  Zap,
  Lock,
  LogOut
} from 'lucide-react';

const API_BASE = import.meta.env.VITE_API_BASE || (import.meta.env.DEV ? 'http://localhost:3001' : window.location.origin);

/**
 * Mini Markdown renderer — handles bold, italic, headings, bullets, code snippets
 */
function MarkdownText({ text }) {
  if (!text) return null;
  const lines = text.split('\n');

  return (
    <>
      {lines.map((line, idx) => {
        // Heading ## or ###
        if (line.startsWith('### ')) {
          return <h4 key={idx} style={{ fontWeight: 700, fontSize: '15px', margin: '10px 0 6px', color: 'var(--text-main)' }}>{renderInline(line.slice(4))}</h4>;
        }
        if (line.startsWith('## ')) {
          return <h3 key={idx} style={{ fontWeight: 700, fontSize: '16px', margin: '12px 0 6px', color: 'var(--text-main)' }}>{renderInline(line.slice(3))}</h3>;
        }
        // Bullet list
        if (line.match(/^[\-\*•] /)) {
          return <li key={idx} style={{ marginLeft: '16px', marginBottom: '5px', fontSize: '14.5px', listStyleType: 'disc', color: 'var(--text-main)' }}>{renderInline(line.slice(2))}</li>;
        }
        // Numbered list
        if (line.match(/^\d+\. /)) {
          const content = line.replace(/^\d+\. /, '');
          return <li key={idx} style={{ marginLeft: '16px', marginBottom: '5px', fontSize: '14.5px', listStyleType: 'decimal', color: 'var(--text-main)' }}>{renderInline(content)}</li>;
        }
        // Horizontal rule
        if (line.trim() === '---' || line.trim() === '***') {
          return <hr key={idx} style={{ border: 'none', borderTop: '1px solid var(--border-color)', margin: '12px 0' }} />;
        }
        // Empty line = paragraph spacer
        if (!line.trim()) {
          return <div key={idx} style={{ height: '8px' }} />;
        }
        // Regular paragraph
        return <p key={idx} style={{ marginBottom: '6px', fontSize: '14.5px', lineHeight: '1.65', color: 'var(--text-main)' }}>{renderInline(line)}</p>;
      })}
    </>
  );
}

function renderInline(text) {
  // Split by inline patterns: **bold**, *italic*, `code`
  const parts = [];
  const regex = /(`[^`]+`|\*\*[^\*]+\*\*|\*[^\*]+\*)/g;
  let last = 0;
  let match;
  let key = 0;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > last) {
      parts.push(<span key={key++}>{text.slice(last, match.index)}</span>);
    }
    const raw = match[0];
    if (raw.startsWith('**')) {
      parts.push(<strong key={key++} style={{ fontWeight: 700, color: 'var(--text-main)' }}>{raw.slice(2, -2)}</strong>);
    } else if (raw.startsWith('`')) {
      parts.push(<code key={key++} style={{ background: 'rgba(14,165,233,0.12)', padding: '1px 6px', borderRadius: '4px', fontSize: '13px', fontFamily: 'monospace', color: 'var(--primary)' }}>{raw.slice(1, -1)}</code>);
    } else {
      parts.push(<em key={key++} style={{ fontStyle: 'italic', opacity: 0.85 }}>{raw.slice(1, -1)}</em>);
    }
    last = match.index + raw.length;
  }
  if (last < text.length) {
    parts.push(<span key={key++}>{text.slice(last)}</span>);
  }
  return parts.length ? parts : text;
}

export default function App() {
  // Navigation State
  const [activeTab, setActiveTab] = useState('chat');
  
  // Knowledge Base State
  const [sources, setSources] = useState([]);
  const [logs, setLogs] = useState([]);
  const [settings, setSettings] = useState({
    syncIntervalMinutes: 60,
    geminiModel: 'gemini-2.0-flash',
    temperature: 0.2,
    schedulerEnabled: true
  });
  const [stats, setStats] = useState({
    totalWeb: 0,
    totalFiles: 0,
    totalChunks: 0,
    schedulerStatus: 'Active'
  });

  // Scraping forms input state
  const [webUrl, setWebUrl] = useState('');
  const [maxDepth, setMaxDepth] = useState('1');
  const [activeFormTab, setActiveFormTab] = useState('web');
  
  // File upload drag & drop visual states
  const [fileToUpload, setFileToUpload] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);

  // Widget preview customizer configurations
  const [widgetThemeColor, setWidgetThemeColor] = useState('#0ea5e9');
  const [widgetTitle, setWidgetTitle] = useState('Asistente Catamarca');
  const [widgetWelcome, setWidgetWelcome] = useState('¡Hola! Soy tu asistente Cape-Bot. ¿En qué puedo ayudarte sobre la información oficial cargada?');
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  // Chat window state
  const [chatMessages, setChatMessages] = useState([
    { role: 'bot', text: '¡Hola! Soy tu asistente de Cape-Bot, programado con un tono súper cálido y amigable. ¿En qué puedo ayudarte hoy sobre la información oficial que has cargado en mi sistema?', time: getFormattedTime() }
  ]);
  const [userQuestion, setUserQuestion] = useState('');
  const [isBotTyping, setIsBotTyping] = useState(false);
  const [chatCitations, setChatCitations] = useState([]);
  const [activeCitationText, setActiveCitationText] = useState('');
  const [citationTitle, setCitationTitle] = useState('');

  // Settings modification inputs
  const [settingsForm, setSettingsForm] = useState({
    syncIntervalMinutes: 60,
    geminiModel: 'gemini-2.0-flash',
    temperature: 0.2,
    geminiApiKey: '',
    schedulerEnabled: true,
    botName: 'Cape-Bot'
  });

  // Admin Authentication State
  const [adminToken, setAdminToken] = useState(localStorage.getItem('cape_bot_admin_token') || '');
  const [adminUsernameInput, setAdminUsernameInput] = useState('');
  const [adminPasswordInput, setAdminPasswordInput] = useState('');
  const [isAuthLoading, setIsAuthLoading] = useState(false);

  // Global loading states
  const [globalLoading, setGlobalLoading] = useState(false);
  const [notification, setNotification] = useState(null);

  // Time formatting helper
  function getFormattedTime() {
    return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  // Auto trigger fetching on intervals
  useEffect(() => {
    fetchSources();
    fetchLogs();
    fetchSettings();
    
    // Poll sources and logs every 5 seconds to show scraping progress in real time
    const interval = setInterval(() => {
      fetchSourcesSilently();
      fetchLogsSilently();
    }, 5000);

    return () => clearInterval(interval);
  }, []);

  // Compute Stats when sources change
  useEffect(() => {
    const web = sources.filter(s => s.type === 'web').length;
    const files = sources.filter(s => s.type === 'file').length;
    const chunks = sources.reduce((acc, s) => acc + (s.chunksCount || 0), 0);
    setStats({
      totalWeb: web,
      totalFiles: files,
      totalChunks: chunks,
      schedulerStatus: sources.some(s => s.status === 'indexing') ? 'Scraping...' : 'Idle • Active'
    });
  }, [sources]);

  // Toast notification alert helper
  const showToast = (message, type = 'success') => {
    setNotification({ message, type });
    setTimeout(() => setNotification(null), 4000);
  };

  // API Call: Fetch all sources
  const fetchSources = async () => {
    setGlobalLoading(true);
    await fetchSourcesSilently();
    setGlobalLoading(false);
  };

  const fetchSourcesSilently = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/sources`);
      const data = await res.json();
      if (data.success) {
        setSources(data.sources);
      }
    } catch (err) {
      console.error('Error fetching sources:', err);
    }
  };

  // API Call: Fetch logs
  const fetchLogs = async () => {
    await fetchLogsSilently();
  };

  const fetchLogsSilently = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/logs`);
      const data = await res.json();
      if (data.success) {
        setLogs(data.logs);
      }
    } catch (err) {
      console.error('Error fetching logs:', err);
    }
  };

  // API Call: Fetch settings
  const fetchSettings = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/settings`);
      const data = await res.json();
      if (data.success) {
        setSettings(data.settings);
        setSettingsForm({
          syncIntervalMinutes: data.settings.syncIntervalMinutes,
          geminiModel: data.settings.geminiModel,
          temperature: data.settings.temperature,
          geminiApiKey: '', // do not show API key in UI directly for security
          schedulerEnabled: data.settings.schedulerEnabled !== false,
          botName: data.settings.botName || 'Cape-Bot'
        });
      }
    } catch (err) {
      console.error('Error fetching settings:', err);
    }
  };

  // API Call: Add Web URL
  const handleAddWeb = async (e) => {
    e.preventDefault();
    if (!webUrl) return;

    try {
      setGlobalLoading(true);
      const res = await fetch(`${API_BASE}/api/sources/web`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: webUrl, maxDepth: parseInt(maxDepth) })
      });
      const data = await res.json();
      setGlobalLoading(false);

      if (data.success) {
        showToast('Web agregada con éxito. Iniciando rastreo e indexación...');
        setWebUrl('');
        fetchSources();
        fetchLogs();
      } else {
        showToast(data.error || 'Error al agregar página web', 'error');
      }
    } catch (err) {
      setGlobalLoading(false);
      showToast('Error de red al registrar la URL.', 'error');
    }
  };

  // File Upload Handlers (Base64 JSON API)
  const handleDragOver = (e) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    const files = e.dataTransfer.files;
    if (files.length > 0) {
      setFileToUpload(files[0]);
    }
  };

  const handleFileChange = (e) => {
    const files = e.target.files;
    if (files.length > 0) {
      setFileToUpload(files[0]);
    }
  };

  const handleFileUpload = async () => {
    if (!fileToUpload) return;

    const file = fileToUpload;
    const reader = new FileReader();
    setIsUploading(true);

    reader.onload = async (e) => {
      try {
        const base64Data = e.target.result.split(',')[1];
        
        const res = await fetch(`${API_BASE}/api/sources/file`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            filename: file.name,
            fileData: base64Data
          })
        });

        const data = await res.json();
        setIsUploading(false);

        if (data.success) {
          showToast(`Archivo "${file.name}" indexado y guardado correctamente.`);
          setFileToUpload(null);
          fetchSources();
          fetchLogs();
        } else {
          showToast(data.error || 'Error al cargar el archivo', 'error');
        }
      } catch (err) {
        setIsUploading(false);
        showToast('Error en la carga del archivo.', 'error');
      }
    };

    reader.readAsDataURL(file);
  };

  // API Call: Delete Source
  const handleDeleteSource = async (id, title) => {
    if (!confirm(`¿Estás seguro de que deseas eliminar la fuente "${title}" y todas sus citas de texto?`)) {
      return;
    }

    try {
      setGlobalLoading(true);
      const res = await fetch(`${API_BASE}/api/sources/${id}`, {
        method: 'DELETE'
      });
      const data = await res.json();
      setGlobalLoading(false);

      if (data.success) {
        showToast('Fuente eliminada.');
        fetchSources();
        fetchLogs();
      } else {
        showToast(data.error || 'Error al eliminar fuente', 'error');
      }
    } catch (err) {
      setGlobalLoading(false);
      showToast('Error de red al eliminar.', 'error');
    }
  };

  // API Call: Manual Force Sync
  const handleForceSync = async (id, title) => {
    try {
      showToast(`Iniciando re-rastreo de "${title}"...`);
      const res = await fetch(`${API_BASE}/api/sources/${id}/sync`, {
        method: 'POST'
      });
      const data = await res.json();
      if (data.success) {
        fetchSources();
        fetchLogs();
      } else {
        showToast(data.error || 'Error de sincronización', 'error');
      }
    } catch (err) {
      showToast('Error de conexión al forzar sincronización.', 'error');
    }
  };

  // API Call: Manually trigger embedding generation for a source
  const handleEmbedSource = async (id, title) => {
    try {
      showToast(`Generando embeddings para "${title}"...`);
      const res = await fetch(`${API_BASE}/api/sources/${id}/embed`, {
        method: 'POST'
      });
      const data = await res.json();
      if (data.success) {
        showToast(data.message || 'Embeddings iniciados en segundo plano.');
        fetchLogs();
      } else {
        showToast(data.error || 'Error al generar embeddings', 'error');
      }
    } catch (err) {
      showToast('Error de conexión al generar embeddings.', 'error');
    }
  };

  // API Call: Chat prompt submit
  const handleChatSubmit = async (e) => {
    e.preventDefault();
    if (!userQuestion.trim()) return;

    const question = userQuestion.trim();
    // Add user message to chat list
    setChatMessages(prev => [...prev, { role: 'user', text: question, time: getFormattedTime() }]);
    setUserQuestion('');
    setIsBotTyping(true);

    try {
      const res = await fetch(`${API_BASE}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question })
      });
      const data = await res.json();
      setIsBotTyping(false);

      if (data.success && data.data) {
        const { answer, sources } = data.data;
        
        // Add bot answer
        setChatMessages(prev => [...prev, { 
          role: 'bot', 
          text: answer, 
          time: getFormattedTime(),
          sources: sources
        }]);

        // auto-scroll
        const container = document.getElementById('chat-messages-scroll');
        if (container) {
          setTimeout(() => container.scrollTop = container.scrollHeight, 100);
        }
      } else {
        setChatMessages(prev => [...prev, { 
          role: 'bot', 
          text: 'Lo siento, ocurrió un error en el servidor al intentar contestar tu pregunta.', 
          time: getFormattedTime() 
        }]);
      }
    } catch (err) {
      setIsBotTyping(false);
      setChatMessages(prev => [...prev, { 
        role: 'bot', 
        text: 'Error de red. Asegúrate de que el backend de Cape-Bot está corriendo en el puerto 3001.', 
        time: getFormattedTime() 
      }]);
    }
  };

  // Clear Chat history
  const clearChatHistory = () => {
    setChatMessages([
      { role: 'bot', text: 'Historial de chat limpiado. ¿En qué más te puedo ayudar hoy sobre los datos indexados?', time: getFormattedTime() }
    ]);
    setChatCitations([]);
    setActiveCitationText('');
  };

  // Clear Logs
  const handleClearLogs = async () => {
    try {
      const res = await fetch(`${API_BASE}/api/logs/clear`, { method: 'POST' });
      if ((await res.json()).success) {
        setLogs([]);
        showToast('Historial de logs limpio.');
      }
    } catch (e) {
      showToast('Error al vaciar logs.', 'error');
    }
  };

  // API Call: Admin Login
  const handleAdminLogin = async (e) => {
    e.preventDefault();
    if (!adminUsernameInput || !adminPasswordInput) {
      showToast('Por favor completa todos los campos.', 'warn');
      return;
    }
    
    try {
      setIsAuthLoading(true);
      const res = await fetch(`${API_BASE}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: adminUsernameInput, password: adminPasswordInput })
      });
      const data = await res.json();
      setIsAuthLoading(false);
      
      if (data.success && data.token) {
        setAdminToken(data.token);
        localStorage.setItem('cape_bot_admin_token', data.token);
        showToast('Sesión iniciada con éxito. ¡Bienvenido, Administrador!', 'success');
        setAdminUsernameInput('');
        setAdminPasswordInput('');
        fetchSettings();
      } else {
        showToast(data.error || 'Credenciales incorrectas.', 'error');
      }
    } catch (err) {
      setIsAuthLoading(false);
      showToast('Error al conectar con el servidor de autenticación.', 'error');
    }
  };

  // API Call: Admin Logout
  const handleAdminLogout = async () => {
    try {
      await fetch(`${API_BASE}/api/auth/logout`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${adminToken}` }
      });
    } catch (e) {
      console.warn('Silent logout failed', e);
    }
    setAdminToken('');
    localStorage.removeItem('cape_bot_admin_token');
    showToast('Sesión cerrada con éxito.');
  };

  // API Call: Save System Settings
  const handleSaveSettings = async (e) => {
    e.preventDefault();
    try {
      setGlobalLoading(true);
      const headers = { 
        'Content-Type': 'application/json' 
      };
      if (adminToken) {
        headers['Authorization'] = `Bearer ${adminToken}`;
      }

      const res = await fetch(`${API_BASE}/api/settings`, {
        method: 'POST',
        headers,
        body: JSON.stringify(settingsForm)
      });

      if (res.status === 401 || res.status === 403) {
        setAdminToken('');
        localStorage.removeItem('cape_bot_admin_token');
        showToast('Sesión de administrador expirada o incorrecta. Por favor, inicia sesión de nuevo.', 'error');
        setGlobalLoading(false);
        return;
      }

      const data = await res.json();
      setGlobalLoading(false);

      if (data.success) {
        showToast('Configuraciones generales guardadas. El planificador se ha reiniciado.');
        fetchSettings();
        fetchLogs();
      } else {
        showToast(data.error || 'Error al guardar configuraciones', 'error');
      }
    } catch (err) {
      setGlobalLoading(false);
      showToast('Error de red al actualizar configuración.', 'error');
    }
  };

  // Copy integration script tag to clipboard
  const handleCopySnippet = () => {
    const snippet = `<script \n  src="${API_BASE}/widget/chat-widget.js" \n  data-title="${widgetTitle}" \n  data-color="${widgetThemeColor}" \n  data-welcome="${widgetWelcome}">\n</script>`;
    navigator.clipboard.writeText(snippet);
    setCopiedSnippet(true);
    showToast('Código de integración copiado al portapapeles.');
    setTimeout(() => setCopiedSnippet(false), 2000);
  };

  if (!adminToken) {
    return (
      <div className="app-container" style={{ justifyContent: 'center', alignItems: 'center' }}>
        {/* Toast Alert Notification */}
        {notification && (
          <div style={{
            position: 'fixed',
            top: '24px',
            right: '24px',
            backgroundColor: notification.type === 'error' ? 'rgba(239, 68, 68, 0.95)' : 'rgba(16, 185, 129, 0.95)',
            color: '#ffffff',
            padding: '12px 24px',
            borderRadius: '12px',
            zIndex: 999999,
            fontFamily: 'var(--font-body)',
            fontSize: '14px',
            fontWeight: 600,
            boxShadow: '0 10px 25px rgba(0,0,0,0.3)',
            backdropFilter: 'var(--glass-blur)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            animation: 'fade-slide 0.3s cubic-bezier(0.16, 1, 0.3, 1) both'
          }}>
            {notification.type === 'error' ? <AlertTriangle size={18} /> : <Check size={18} />}
            {notification.message}
          </div>
        )}

        <div className="glass-card" style={{ width: '100%', maxWidth: '420px', padding: '40px', display: 'flex', flexDirection: 'column', gap: '24px' }}>
          <div className="sidebar-branding" style={{ border: 'none', padding: 0, justifyContent: 'center' }}>
            <div className="logo-icon">
              <Sparkles size={22} />
            </div>
            <div className="logo-text">
              <h2>Cape-Bot</h2>
              <span>Knowledge Suite v2</span>
            </div>
          </div>

          <div style={{ textAlign: 'center' }}>
            <h3 style={{ fontSize: '20px', fontWeight: 700, marginBottom: '8px' }}>Acceso Administrativo</h3>
            <p style={{ fontSize: '13px', color: 'var(--text-muted)' }}>Por favor inicia sesión para continuar</p>
          </div>

          <form onSubmit={handleAdminLogin} style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            <div className="input-group" style={{ marginBottom: 0 }}>
              <label>Nombre de Usuario</label>
              <input 
                type="text" 
                placeholder="Ej: admin" 
                value={adminUsernameInput}
                onChange={(e) => setAdminUsernameInput(e.target.value)}
                required
                disabled={isAuthLoading}
              />
            </div>
            
            <div className="input-group" style={{ marginBottom: 0 }}>
              <label>Contraseña</label>
              <input 
                type="password" 
                placeholder="••••••••••••" 
                value={adminPasswordInput}
                onChange={(e) => setAdminPasswordInput(e.target.value)}
                required
                disabled={isAuthLoading}
              />
            </div>

            <button type="submit" className="btn btn-primary" style={{ width: '100%', marginTop: '8px' }} disabled={isAuthLoading}>
              {isAuthLoading ? (
                <>
                  <RefreshCw size={16} className="spin-anim" /> Verificando...
                </>
              ) : (
                <>
                  <Lock size={16} /> Iniciar Sesión
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="app-container">
      
      {/* Toast Alert Notification */}
      {notification && (
        <div style={{
          position: 'fixed',
          top: '24px',
          right: '24px',
          backgroundColor: notification.type === 'error' ? 'rgba(239, 68, 68, 0.95)' : 'rgba(16, 185, 129, 0.95)',
          color: '#ffffff',
          padding: '12px 24px',
          borderRadius: '12px',
          zIndex: 999999,
          fontFamily: 'var(--font-body)',
          fontSize: '14px',
          fontWeight: 600,
          boxShadow: '0 10px 25px rgba(0,0,0,0.3)',
          backdropFilter: 'var(--glass-blur)',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          animation: 'fade-slide 0.3s cubic-bezier(0.16, 1, 0.3, 1) both'
        }}>
          {notification.type === 'error' ? <AlertTriangle size={18} /> : <Check size={18} />}
          {notification.message}
        </div>
      )}

      {/* Sidebar Navigation */}
      <aside className="sidebar">
        <div className="sidebar-branding">
          <div className="logo-icon">
            <Sparkles size={22} />
          </div>
          <div className="logo-text">
            <h2>Cape-Bot</h2>
            <span>Knowledge Suite v2</span>
          </div>
        </div>

        <nav className="sidebar-menu">
          <div 
            className={`menu-item ${activeTab === 'chat' ? 'active' : ''}`}
            onClick={() => setActiveTab('chat')}
          >
            <MessageSquare size={18} />
            Chatear con el Bot
          </div>
          
          <div 
            className={`menu-item ${activeTab === 'sources' ? 'active' : ''}`}
            onClick={() => setActiveTab('sources')}
          >
            <Database size={18} />
            Base de Conocimiento
          </div>

          <div 
            className={`menu-item ${activeTab === 'embed' ? 'active' : ''}`}
            onClick={() => setActiveTab('embed')}
          >
            <Code size={18} />
            Integración Web
          </div>

          <div 
            className={`menu-item ${activeTab === 'logs' ? 'active' : ''}`}
            onClick={() => setActiveTab('logs')}
          >
            <Terminal size={18} />
            Logs de Actividad
          </div>

          <div 
            className={`menu-item ${activeTab === 'settings' ? 'active' : ''}`}
            onClick={() => setActiveTab('settings')}
          >
            <Settings size={18} />
            Configuración
          </div>

          <div 
            className="menu-item"
            onClick={handleAdminLogout}
            style={{ marginTop: 'auto', color: 'var(--error)', borderColor: 'rgba(239, 68, 68, 0.15)' }}
          >
            <LogOut size={18} />
            Cerrar Sesión
          </div>
        </nav>

        <div className="sidebar-footer">
          <Shield size={12} style={{ marginRight: '6px' }} />
          Entorno Seguro • Windows OS
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="main-content">
        
        {/* Header */}
        <header className="main-header">
          <div className="header-title">
            <h1>
              {activeTab === 'chat' && 'Chat de Consulta'}
              {activeTab === 'sources' && 'Gestor de Conocimientos'}
              {activeTab === 'embed' && 'Código de Integración Web'}
              {activeTab === 'logs' && 'Consola del Sistema'}
              {activeTab === 'settings' && 'Ajustes del Sistema RAG'}
            </h1>
            <p>
              {activeTab === 'chat' && 'Prueba el chatbot y valida sus citas a fuentes oficiales en tiempo real.'}
              {activeTab === 'sources' && 'Administra páginas web recursivas y archivos (PDF, TXT, JSON).'}
              {activeTab === 'embed' && 'Personaliza e inyecta la burbuja flotante de Cape-Bot en cualquier web corporativa.'}
              {activeTab === 'logs' && 'Monitorea las indexaciones automáticas y la detección de cambios del programador.'}
              {activeTab === 'settings' && 'Define el modelo de IA Gemini, parámetros de creatividad y credenciales.'}
            </p>
          </div>

          {/* Quick Metrics */}
          <div className="stats-container">
            <div className="stat-pill" title="Páginas webs cargadas en el scraper">
              <Globe size={14} color="#0ea5e9" />
              Webs: <span className="num">{stats.totalWeb}</span>
            </div>
            <div className="stat-pill" title="Archivos PDF o texto plano cargados">
              <FileText size={14} color="#10b981" />
              Archivos: <span className="num">{stats.totalFiles}</span>
            </div>
            <div className="stat-pill" title="Total de fragmentos procesados en memoria">
              <Layers size={14} color="#f59e0b" />
              Fragmentos: <span className="num">{stats.totalChunks}</span>
            </div>
          </div>
        </header>

        {/* Global Loading overlay */}
        {globalLoading && (
          <div style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(11, 15, 25, 0.75)',
            zIndex: 9999,
            backdropFilter: 'var(--glass-blur)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '16px',
            fontFamily: 'var(--font-heading)'
          }}>
            <RefreshCw size={48} className="spin-anim" style={{ color: 'var(--primary)' }} />
            <p style={{ fontWeight: 600, letterSpacing: '0.05em' }}>Procesando solicitud de Base de Datos...</p>
          </div>
        )}

        {/* VIEW BODIES */}
        <div className="view-body" style={{ display: activeTab === 'chat' ? 'none' : 'flex' }}>
          
          {/* 1. KNOWLEDGE BASE VIEW */}
          {activeTab === 'sources' && (
            <>
              {/* Grid with add URL forms and file uploads */}
              <div className="integration-grid">
                
                {/* Form Module */}
                <div className="glass-card">
                  <div className="tabs-header">
                    <button 
                      className={`tab-btn ${activeFormTab === 'web' ? 'active' : ''}`}
                      onClick={() => setActiveFormTab('web')}
                    >
                      🕷️ Indexar Página Web
                    </button>
                    <button 
                      className={`tab-btn ${activeFormTab === 'file' ? 'active' : ''}`}
                      onClick={() => setActiveFormTab('file')}
                    >
                      📁 Subir Archivo PDF/TXT
                    </button>
                  </div>

                  {activeFormTab === 'web' && (
                    <form onSubmit={handleAddWeb}>
                      <div className="input-group">
                        <label>URL Principal del Sitio</label>
                        <input 
                          type="text" 
                          placeholder="Ej: https://portal.catamarca.gob.ar/" 
                          value={webUrl}
                          onChange={(e) => setWebUrl(e.target.value)}
                          required
                        />
                      </div>
                      <div className="input-group">
                        <label>Profundidad de Rastreo (Crawling Recursivo)</label>
                        <select 
                          value={maxDepth}
                          onChange={(e) => setMaxDepth(e.target.value)}
                        >
                          <option value="0">Solo esta página exacta (Nivel 0)</option>
                          <option value="1">Página principal y subenlaces directos (Nivel 1 - Recomendado)</option>
                          <option value="2">Nivel profundo (Nivel 2)</option>
                        </select>
                        <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                          *El rastreador extraerá información únicamente de páginas que se encuentren bajo el mismo dominio de inicio.
                        </span>
                      </div>
                      <button type="submit" className="btn btn-primary" style={{ width: '100%', marginTop: '10px' }}>
                        <Plus size={16} /> Registrar e Indexar Web
                      </button>
                    </form>
                  )}

                  {activeFormTab === 'file' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                      <div 
                        className={`dropzone ${isDragging ? 'active' : ''}`}
                        onDragOver={handleDragOver}
                        onDragLeave={handleDragLeave}
                        onDrop={handleDrop}
                        onClick={() => document.getElementById('file-picker-input').click()}
                      >
                        <div className="dropzone-icon">
                          <Upload size={24} />
                        </div>
                        <div>
                          {fileToUpload ? (
                            <p style={{ fontWeight: 600, color: 'var(--primary)' }}>📄 {fileToUpload.name}</p>
                          ) : (
                            <>
                              <p style={{ fontWeight: 600 }}>Arrastra un archivo aquí o haz clic para buscar</p>
                              <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>Soporta PDF, TXT, MD o JSON</p>
                            </>
                          )}
                        </div>
                        <input 
                          type="file" 
                          id="file-picker-input" 
                          style={{ display: 'none' }} 
                          accept=".pdf,.txt,.md,.json"
                          onChange={handleFileChange}
                        />
                      </div>
                      {fileToUpload && (
                        <button 
                          onClick={handleFileUpload} 
                          disabled={isUploading}
                          className="btn btn-primary" 
                          style={{ width: '100%' }}
                        >
                          {isUploading ? 'Procesando PDF (por favor espera)...' : 'Confirmar y Guardar en Memoria'}
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Database State Card */}
                <div className="glass-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                  <div>
                    <div className="card-header" style={{ marginBottom: '16px' }}>
                      <h3><Shield size={18} color="var(--primary)" />Estado del Sistema de Memoria</h3>
                    </div>
                    <p style={{ fontSize: '14px', color: 'var(--text-muted)', lineHeight: '1.6', marginBottom: '20px' }}>
                      Cape-Bot v2 usa <strong>PostgreSQL + pgvector</strong> para búsqueda semántica vectorial. Los chunks indexados se embeben automáticamente con OpenRouter tras cada sincronización.
                    </p>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border-color)', paddingBottom: '8px', fontSize: '13px' }}>
                        <span style={{ color: 'var(--text-muted)' }}>Scheduler Automático:</span>
                        {settings.schedulerEnabled !== false ? (
                          <span style={{ fontWeight: 600, color: 'var(--success)' }}>🟢 ACTIVO (Cada {settings.syncIntervalMinutes} min)</span>
                        ) : (
                          <span style={{ fontWeight: 600, color: 'var(--danger, #ef4444)' }}>🔴 INACTIVO (Desactivado)</span>
                        )}
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border-color)', paddingBottom: '8px', fontSize: '13px' }}>
                        <span style={{ color: 'var(--text-muted)' }}>Modelo de Chat:</span>
                        <span style={{ fontWeight: 600, color: 'var(--primary)', fontSize: '11px', fontFamily: 'monospace' }}>🤖 {settings.chatModel || 'minimax/minimax-m2.5'}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border-color)', paddingBottom: '8px', fontSize: '13px' }}>
                        <span style={{ color: 'var(--text-muted)' }}>Modelo de Embeddings:</span>
                        <span style={{ fontWeight: 600, color: 'var(--secondary)', fontSize: '11px', fontFamily: 'monospace' }}>🔢 {settings.embeddingModel || 'openai/text-embedding-3-small'}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: '8px', fontSize: '13px' }}>
                        <span style={{ color: 'var(--text-muted)' }}>Base de Datos:</span>
                        <span style={{ fontFamily: 'monospace', fontSize: '11px', color: 'var(--text-dark)' }}>PostgreSQL + pgvector</span>
                      </div>
                    </div>
                  </div>
                  <button className="btn" onClick={() => { fetchSources(); fetchLogs(); }} style={{ width: '100%', marginTop: '20px' }}>
                    <RefreshCw size={14} /> Refrescar Estado General
                  </button>
                </div>
              </div>

              {/* Sources Table list */}
              <div className="glass-card">
                <div className="card-header">
                  <h3><Layers size={18} />Fuentes Indexadas en la Base de Conocimientos</h3>
                </div>
                <div className="table-container">
                  {sources.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '40px 0', color: 'var(--text-muted)' }}>
                      <HelpCircle size={32} style={{ marginBottom: '12px', display: 'block', margin: '0 auto 12px auto' }} />
                      No hay fuentes registradas. Agrega tu primer sitio web o archivo arriba.
                    </div>
                  ) : (
                    <table>
                      <thead>
                        <tr>
                          <th>Tipo</th>
                          <th>Título / Enlace</th>
                          <th>Fragmentos</th>
                          <th>Último Escaneo</th>
                          <th>Estado Sync</th>
                          <th>Acciones</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sources.map((src) => (
                          <tr key={src.id}>
                            <td>
                              {src.type === 'web' ? (
                                <Globe size={18} color="var(--primary)" />
                              ) : (
                                <FileText size={18} color="var(--secondary)" />
                              )}
                            </td>
                            <td>
                              <div style={{ fontWeight: 600 }}>{src.title}</div>
                              {src.type === 'web' && (
                                <a 
                                  href={src.url} 
                                  target="_blank" 
                                  rel="noreferrer" 
                                  style={{ fontSize: '11px', color: 'var(--text-dark)', textDecoration: 'none' }}
                                >
                                  {src.url}
                                </a>
                              )}
                            </td>
                            <td>
                              <span style={{ fontWeight: 700, color: 'var(--primary)' }}>{src.chunksCount || 0}</span>
                            </td>
                            <td style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
                              {src.lastCrawl ? new Date(src.lastCrawl).toLocaleString() : 'Pendiente...'}
                            </td>
                            <td>
                              <span className={`status-badge ${src.status}`}>
                                {src.status === 'synced' && 'Sincronizado'}
                                {src.status === 'changed' && 'Modificado'}
                                {src.status === 'indexing' && 'Indexando...'}
                                {src.status === 'pending' && 'En Cola'}
                                {src.status === 'failed' && 'Error'}
                              </span>
                              {src.errorMessage && (
                                <div style={{ fontSize: '10px', color: 'var(--error)', marginTop: '4px', maxWidth: '200px' }}>
                                  ⚠️ {src.errorMessage}
                                </div>
                              )}
                            </td>
                            <td>
                              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                                {src.type === 'web' && (
                                  <button 
                                    className="btn btn-sm"
                                    title="Forzar actualización y recrawl ahora"
                                    onClick={() => handleForceSync(src.id, src.title)}
                                    disabled={src.status === 'indexing'}
                                  >
                                    <RefreshCw size={12} className={src.status === 'indexing' ? 'spin-anim' : ''} /> Sync
                                  </button>
                                )}
                                <button 
                                  className="btn btn-sm"
                                  title="Re-generar embeddings vectoriales para búsqueda semántica"
                                  onClick={() => handleEmbedSource(src.id, src.title)}
                                  disabled={src.status === 'indexing' || (src.chunksCount || 0) === 0}
                                  style={{ background: 'rgba(245,158,11,0.15)', borderColor: 'rgba(245,158,11,0.4)', color: '#f59e0b' }}
                                >
                                  <Zap size={12} /> Embeber
                                </button>
                                <button 
                                  className="btn btn-sm btn-danger"
                                  title="Eliminar de la base de conocimiento"
                                  onClick={() => handleDeleteSource(src.id, src.title)}
                                >
                                  <Trash2 size={12} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            </>
          )}

          {/* 2. EMBED INTEGRATION VIEW */}
          {activeTab === 'embed' && (
            <div className="integration-grid">
              
              {/* Customizer Panel */}
              <div className="glass-card">
                <div className="card-header" style={{ marginBottom: '16px' }}>
                  <h3><Code size={18} color="var(--primary)" />Personalizador del Widget Flotante</h3>
                </div>
                <p style={{ fontSize: '13.5px', color: 'var(--text-muted)', lineHeight: '1.6', marginBottom: '24px' }}>
                  Configura la burbuja flotante del chatbot para que se integre de forma harmoniosa con el estilo visual de tu sitio web de destino.
                </p>

                <div className="input-group">
                  <label>Color Temático (Hexadecimal)</label>
                  <div className="input-row">
                    <input 
                      type="text" 
                      placeholder="#0ea5e9" 
                      value={widgetThemeColor} 
                      onChange={(e) => setWidgetThemeColor(e.target.value)}
                    />
                    <input 
                      type="color" 
                      style={{ width: '52px', height: '46px', padding: 0, border: 'none', borderRadius: '8px', cursor: 'pointer' }}
                      value={widgetThemeColor}
                      onChange={(e) => setWidgetThemeColor(e.target.value)}
                    />
                  </div>
                </div>

                <div className="input-group">
                  <label>Título del Chat</label>
                  <input 
                    type="text" 
                    placeholder="Asistente Catamarca" 
                    value={widgetTitle}
                    onChange={(e) => setWidgetTitle(e.target.value)}
                  />
                </div>

                <div className="input-group">
                  <label>Mensaje de Bienvenida Inicial</label>
                  <textarea 
                    rows="3"
                    value={widgetWelcome}
                    onChange={(e) => setWidgetWelcome(e.target.value)}
                  />
                </div>

                <div style={{ marginTop: '24px', borderTop: '1px solid var(--border-color)', paddingTop: '20px' }}>
                  <label style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-muted)', display: 'block', marginBottom: '10px' }}>
                    Código HTML para copiar en tu Web:
                  </label>
                  <div className="snippet-box">
                    <button className="snippet-copy-btn" onClick={handleCopySnippet}>
                      {copiedSnippet ? '¡Copiado!' : 'Copiar Código'}
                    </button>
                    <code>{`<script 
  src="${API_BASE}/widget/chat-widget.js" 
  data-title="${widgetTitle}" 
  data-color="${widgetThemeColor}" 
  data-welcome="${widgetWelcome}">
</script>`}</code>
                  </div>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)', lineHeight: '1.4', display: 'block' }}>
                    *Copia este script e insértalo justo antes del cierre de la etiqueta <code>&lt;/body&gt;</code> de tu archivo HTML.
                  </span>
                </div>
              </div>

              {/* Widget Preview Simulator Box */}
              <div className="glass-card" style={{ display: 'flex', flexDirection: 'column' }}>
                <div className="card-header">
                  <h3><Sparkles size={18} />Simulación Interactiva del Widget</h3>
                </div>
                <p style={{ fontSize: '13.5px', color: 'var(--text-muted)', lineHeight: '1.6', marginBottom: '20px' }}>
                  Así lucirá el botón flotante del bot en tu sitio web. Pasa el cursor y observa sus micro-animaciones.
                </p>

                <div className="widget-preview-sandbox">
                  <div className="sandbox-welcome">
                    <Globe size={48} style={{ marginBottom: '16px', color: 'rgba(255,255,255,0.06)' }} />
                    <p style={{ fontSize: '14px', color: 'var(--text-dark)' }}>Tu sitio web corporativo</p>
                  </div>
                  
                  {/* Floating Bubble preview */}
                  <div 
                    className="sandbox-floating-preview"
                    style={{
                      background: `linear-gradient(135deg, ${widgetThemeColor}, #0284c7)`,
                      boxShadow: `0 10px 20px rgba(0,0,0,0.3), 0 0 15px ${widgetThemeColor}40`
                    }}
                  >
                    <MessageSquare size={22} />
                  </div>
                </div>

                <div style={{ marginTop: '20px', backgroundColor: 'rgba(14, 165, 233, 0.05)', padding: '16px', borderRadius: '12px', border: '1px solid rgba(14, 165, 233, 0.1)', display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
                  <HelpCircle size={20} color="var(--primary)" style={{ flexShrink: 0, marginTop: '2px' }} />
                  <div style={{ fontSize: '12px', lineHeight: '1.5' }}>
                    <strong>¿Cómo funciona?</strong> Cuando tu sitio web externo carga este script, la burbuja se inyecta automáticamente en la esquina de la pantalla. Al hacer clic, se abre una ventana de conversación flotante conectada directamente a esta base de conocimientos.
                  </div>
                </div>
              </div>

            </div>
          )}

          {/* 3. LOGS VIEWER VIEW */}
          {activeTab === 'logs' && (
            <div className="glass-card">
              <div className="card-header">
                <h3><Terminal size={18} color="var(--primary)" />Historial de logs de sincronización automática</h3>
                <div style={{ display: 'flex', gap: '10px' }}>
                  <button className="btn btn-sm" onClick={fetchLogs}>
                    <RefreshCw size={12} /> Forzar Refrescar
                  </button>
                  <button className="btn btn-sm btn-danger" onClick={handleClearLogs}>
                    Limpiar Consola
                  </button>
                </div>
              </div>
              
              <div className="terminal-console">
                {logs.length === 0 ? (
                  <div style={{ color: 'var(--text-dark)', fontSize: '13px', fontStyle: 'italic' }}>
                    &gt; Consola Cape-Bot iniciada. Esperando eventos del rastreador automático...
                  </div>
                ) : (
                  logs.map((log) => (
                    <div key={log.id} className={`terminal-line ${log.type}`}>
                      <span className="time">[{new Date(log.timestamp).toLocaleTimeString()}]</span>
                      <span className="content">&gt; {log.message}</span>
                    </div>
                  ))
                )}
              </div>
              <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '8px', display: 'block' }}>
                *La consola almacena los últimos 200 eventos de indexación, sincronización de cambio y errores para auditoría de sistema.
              </span>
            </div>
          )}

          {/* 4. SETTINGS CONFIG VIEW */}
          {activeTab === 'settings' && (
            <div className="glass-card" style={{ maxWidth: '720px', margin: '0 auto' }}>
              <div className="card-header" style={{ borderBottom: '1px solid var(--border-color)', paddingBottom: '16px', marginBottom: '20px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Settings size={18} color="var(--primary)" />
                  <h3 style={{ margin: 0 }}>Parámetros del Motor de Búsqueda RAG</h3>
                </div>
              </div>
              <form onSubmit={handleSaveSettings} style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                <div className="input-group">
                  <label>Nombre del Bot / Asistente Virtual</label>
                  <input 
                    type="text" 
                    placeholder="Ej: Cape-Bot" 
                    value={settingsForm.botName}
                    onChange={(e) => setSettingsForm({ ...settingsForm, botName: e.target.value })}
                    required
                  />
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                    *Nombre oficial con el que el chatbot se identificará ante los usuarios finales.
                  </span>
                </div>

                <div className="input-group">
                  <label>Google Gemini API Key (Requerido para Respuestas de IA)</label>
                  <input 
                    type="text" 
                    placeholder="Ingresa tu GEMINI_API_KEY (Ej: AIzaSy...)" 
                    value={settingsForm.geminiApiKey}
                    onChange={(e) => setSettingsForm({ ...settingsForm, geminiApiKey: e.target.value })}
                  />
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                    *Las claves de API se almacenan de forma segura de forma local en tu archivo <code>.env</code> y se inyectan en tiempo de ejecución. Dejar vacío si solo deseas usar búsqueda por palabras clave en Modo Local offline.
                  </span>
                </div>

                <div className="input-group">
                  <label>Modelo Gemini Generativo</label>
                  <select 
                    value={settingsForm.geminiModel}
                    onChange={(e) => setSettingsForm({ ...settingsForm, geminiModel: e.target.value })}
                  >
                    <option value="gemini-2.0-flash">Gemini 2.0 Flash (Recomendado)</option>
                    <option value="gemini-2.0-flash-lite">Gemini 2.0 Flash-Lite (Eficiente)</option>
                    <option value="gemini-2.5-pro">Gemini 2.5 Pro (Razonamiento Avanzado)</option>
                  </select>
                </div>

                <div className="input-group">
                  <label>Estado del Scheduler Automático</label>
                  <select 
                    value={settingsForm.schedulerEnabled ? 'true' : 'false'}
                    onChange={(e) => setSettingsForm({ ...settingsForm, schedulerEnabled: e.target.value === 'true' })}
                  >
                    <option value="true">Activo (Sincronización periódica en segundo plano)</option>
                    <option value="false">Desactivado (Sincronización manual únicamente)</option>
                  </select>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                    *Desactiva el planificador automático si prefieres actualizar manualmente las páginas web usando el botón 🔄 o para evitar cualquier consumo de red y tokens en segundo plano.
                  </span>
                </div>

                <div className="input-group">
                  <label>Intervalo de Sincronización (Minutos)</label>
                  <input 
                    type="number" 
                    min="5" 
                    value={settingsForm.syncIntervalMinutes}
                    onChange={(e) => setSettingsForm({ ...settingsForm, syncIntervalMinutes: e.target.value })}
                  />
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                    *Frecuencia con la que el Scheduler recargará las webs en segundo plano y comparará hashes SHA-256 para identificar si los contenidos han cambiado.
                  </span>
                </div>

                <div className="input-group">
                  <label>Creatividad del Modelo (Temperatura: {settingsForm.temperature})</label>
                  <input 
                    type="range" 
                    min="0" 
                    max="1" 
                    step="0.1"
                    value={settingsForm.temperature}
                    onChange={(e) => setSettingsForm({ ...settingsForm, temperature: parseFloat(e.target.value) })}
                  />
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: 'var(--text-dark)' }}>
                    <span>Estricto Grounding (0.0)</span>
                    <span>Creativo (1.0)</span>
                  </div>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                    *Para evitar alucinaciones y forzar al bot a responder <strong>únicamente</strong> basándose en tu información cargada, recomendamos mantener la temperatura baja (0.2 o menor).
                  </span>
                </div>

                <button type="submit" className="btn btn-primary" style={{ marginTop: '10px' }}>
                  Guardar Configuraciones
                </button>

              </form>
            </div>
          )}

        </div>

        {/* 5. LIVE CHAT VIEW (RENDERS FULL SCREEN RATHER THAN INSIDE BODY TO MAXIMIZE UI REAL ESTATE) */}
        {activeTab === 'chat' && (
          <div className="chat-layout">
            
            {/* Main conversational window */}
            <div className="chat-panel">
              <div className="chat-messages-container" id="chat-messages-scroll">
                
                {chatMessages.map((msg, index) => (
                  <div key={index} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    
                    {/* Conversational bubble */}
                    <div className={`message-bubble ${msg.role === 'user' ? 'user' : 'bot'}`}>
                      <div className="message-content">
                        {msg.role === 'user' ? (
                          <p style={{ fontSize: '14.5px', lineHeight: '1.6', color: '#fff' }}>{msg.text}</p>
                        ) : (
                          <MarkdownText text={msg.text} />
                        )}
                      </div>
                      <div className="message-info">
                        {msg.role === 'user' ? 'Tú' : '🤖 Cape-Bot'} • {msg.time}
                      </div>
                    </div>

                    {/* Sources citation badges associated with this message */}
                    {msg.sources && msg.sources.length > 0 && (
                      <div className="sources-citations">
                        {msg.sources.map((s, sIdx) => {
                          const simpleTitle = s.title.replace('www.', '').substring(0, 22);
                          return (
                            <div 
                              key={sIdx} 
                              className="source-badge"
                              onClick={() => {
                                setCitationTitle(s.title);
                                // Search corresponding chunks in state to show matching text
                                const matchingSourceText = sources.find(src => src.id === s.id);
                                const fullUrl = s.url;
                                setActiveCitationText(`Esta respuesta contiene referencias de la fuente oficial "${s.title}" (${fullUrl}). El bot extrajo la información indexada más relevante de esta sección.`);
                                // Open citations drawer
                              }}
                            >
                              📄 {simpleTitle}
                            </div>
                          );
                        })}
                      </div>
                    )}

                  </div>
                ))}

                {/* Bot Typing Simulator loader */}
                {isBotTyping && (
                  <div className="message-bubble bot" style={{ animation: 'fade-slide 0.3s cubic-bezier(0.16, 1, 0.3, 1) both' }}>
                    <div className="message-content" style={{ padding: '14px 20px' }}>
                      <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                        <span className="typing-dot"></span>
                        <span className="typing-dot"></span>
                        <span className="typing-dot"></span>
                      </div>
                    </div>
                    <div className="message-info">🤖 Cape-Bot está analizando tu consulta...</div>
                  </div>
                )}
              </div>

              {/* Input Form console */}
              <div className="chat-input-container">
                <form onSubmit={handleChatSubmit} className="chat-input-wrapper">
                  <input 
                    type="text" 
                    id="chat-question-input"
                    placeholder="Haz una consulta (ej: ¿Cuáles son los ministerios de Catamarca?)..."
                    value={userQuestion}
                    onChange={(e) => setUserQuestion(e.target.value)}
                    autoComplete="off"
                    disabled={isBotTyping}
                    required
                  />
                  <button type="submit" className="chat-send-btn" disabled={isBotTyping} title="Enviar consulta">
                    {isBotTyping ? <RefreshCw size={16} className="spin-anim" /> : <Send size={16} />}
                  </button>
                </form>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '12px', fontSize: '11px', color: 'var(--text-dark)' }}>
                  <span>🔒 Grounding Estricto — Respuestas limitadas a la base de conocimiento cargada.</span>
                  <span style={{ cursor: 'pointer', color: 'var(--primary)', fontWeight: 600, transition: 'opacity 0.2s' }} onClick={clearChatHistory}>🧹 Limpiar Conversación</span>
                </div>
              </div>

            </div>

            {/* Sidebar citations checker */}
            <div className="chat-sidebar">
              <div className="sidebar-section-title">🕵️ Analizador de Referencias</div>
              {activeCitationText ? (
                <div className="citation-card cb-message-appear">
                  <h4>{citationTitle}</h4>
                  <p>{activeCitationText}</p>
                  <div style={{ marginTop: '8px', borderTop: '1px solid var(--border-color)', paddingTop: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '11px', color: 'var(--success)', fontWeight: 600 }}>Cita Verificada</span>
                    <button className="btn btn-sm btn-primary" style={{ padding: '4px 8px', fontSize: '10px' }} onClick={() => setActiveCitationText('')}>Cerrar</button>
                  </div>
                </div>
              ) : (
                <div style={{ textAlign: 'center', padding: '40px 0', color: 'var(--text-dark)', border: '1px dashed var(--border-color)', borderRadius: '12px', fontSize: '13px' }}>
                  <HelpCircle size={24} style={{ display: 'block', margin: '0 auto 12px auto' }} />
                  Haz clic sobre las etiquetas de fuentes citadas (📄) debajo de las respuestas del bot para verificar y auditar sus referencias.
                </div>
              )}

              <div style={{ marginTop: 'auto', backgroundColor: 'rgba(255, 255, 255, 0.02)', padding: '16px', borderRadius: '12px', border: '1px solid var(--border-color)', fontSize: '12px', lineHeight: '1.5' }}>
                <strong>Acerca de RAG:</strong> La técnica RAG (Generación Aumentada por Recuperación) busca fragmentos de páginas y archivos de la base de conocimientos y se los entrega al modelo de lenguaje como contexto de verdad incuestionable. Esto ahorra tokens y previene el invento de datos.
              </div>
            </div>

          </div>
        )}

      </main>
    </div>
  );
}
