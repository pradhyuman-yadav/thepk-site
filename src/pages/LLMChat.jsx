import React, { useState, useEffect, useRef } from 'react';
import { fetchJson } from '../utils/api';

const MAX_PROMPT = 2000; // same limit as server/chat.js

const LLMChat = () => {
  const [messages, setMessages] = useState([
    {
      id: 1,
      role: 'assistant',
      content: "Hello! I'm an AI assistant powered by a locally deployed open-source SLM/LLM. I read each message on its own and do not remember earlier ones, so include everything I need in your question.",
      timestamp: new Date()
    }
  ]);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [models, setModels] = useState([]);
  const [selectedModel, setSelectedModel] = useState('');
  const [error, setError] = useState('');
  const [isStreaming, setIsStreaming] = useState(true);
  const messagesBoxRef = useRef(null);
  const followRef = useRef(true); // false while the visitor reads further up
  const inputRef = useRef(null);
  const formRef = useRef(null);
  const nextId = useRef(2);
  const request = useRef(null);

  useEffect(() => {
    fetchModels();
    // Leaving the page stops the reply, which frees the model for the next visitor
    return () => request.current?.abort();
  }, []);

  useEffect(() => {
    if (messagesBoxRef.current && followRef.current) {
      messagesBoxRef.current.scrollTop = messagesBoxRef.current.scrollHeight;
    }
  }, [messages]);

  // The server holds the backend key and applies the limits (server/chat.js)
  const fetchModels = async () => {
    try {
      const data = await fetchJson('/api/chat/models');
      if (!data.models?.length) throw new Error('No models are available.');
      setModels(data.models);
      setSelectedModel(data.models[0].name);
      setError('');
    } catch (err) {
      setError(err.message);
    }
  };

  // Reads the event stream and calls onText with the reply so far. Returns the full reply.
  const requestReply = async (prompt, onText) => {
    const response = await fetch('/api/chat/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: selectedModel, prompt }),
      signal: request.current.signal
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || `The chat returned an error (${response.status}).`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let fullText = '';
    let buffer = '';
    const readLine = (line) => {
      if (!line.startsWith('data: ')) return;
      let data;
      try {
        data = JSON.parse(line.slice(6));
      } catch {
        return; // ignore malformed lines
      }
      if (data.error) throw new Error(data.error);
      if (data.text) {
        fullText += data.text;
        onText?.(fullText);
      }
    };
    for (;;) {
      const { done, value } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = done ? '' : lines.pop();
      lines.forEach((line) => readLine(line.trim()));
      if (done) break;
    }
    if (!fullText.trim()) throw new Error('The model sent an empty reply.');
    return fullText;
  };

  const trackScroll = ({ currentTarget: box }) => {
    followRef.current = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
  };

  const sendMessage = async (e) => {
    e.preventDefault();
    if (!inputValue.trim() || !selectedModel || isLoading) return;

    const prompt = inputValue.trim();
    const add = (role, content) => {
      const id = nextId.current++;
      setMessages(prev => [...prev, { id, role, content, timestamp: new Date() }]);
      return id;
    };
    followRef.current = true;
    inputRef.current?.focus(); // the Send button is about to disappear
    add('user', prompt);
    setInputValue('');
    setIsLoading(true);
    setError('');
    const controller = new AbortController();
    request.current = controller;

    try {
      if (isStreaming) {
        let id = null;
        await requestReply(prompt, (text) => {
          if (id === null) id = add('assistant', text);
          else setMessages(prev => prev.map(m => m.id === id ? { ...m, content: text } : m));
        });
      } else {
        add('assistant', await requestReply(prompt));
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(err.message);
      setInputValue(current => current || prompt); // so nothing has to be typed again
    } finally {
      if (request.current === controller) {
        // Stop disappears now; whoever is on it continues in the message box
        if (formRef.current?.contains(document.activeElement)) inputRef.current?.focus();
        setIsLoading(false);
      }
    }
  };

  return (
    <div className="llm-chat-page">
      <header className="page-header">
        <h1 className="page-title">AI Chat</h1>
        <p className="page-subtitle">Locally deployed SLM/LLM, an MLOps showcase</p>
      </header>

      <div className="chat-container">
        <div className="chat-sidebar">
          <div className="chat-sidebar-section">
            <label className="chat-label" htmlFor="model-select">Model</label>
            <select
              id="model-select"
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              className="model-select"
            >
              {models.map(model => (
                <option key={model.name} value={model.name}>{model.name}</option>
              ))}
            </select>
          </div>

          <div className="chat-sidebar-section">
            <label className="chat-label">
              <input
                type="checkbox"
                checked={isStreaming}
                onChange={(e) => setIsStreaming(e.target.checked)}
                style={{ marginRight: '.4rem' }}
              />
              Streaming Response
            </label>
          </div>

          <div className="chat-sidebar-section">
            <h2 className="chat-sidebar-heading">MLOps Skills</h2>
            <ul className="chat-sidebar-list">
              <li>Model serving &amp; inference optimization</li>
              <li>Streaming &amp; non-streaming responses</li>
              <li>API authentication &amp; security</li>
              <li>Error handling &amp; resilience</li>
            </ul>
          </div>

          <div className="chat-sidebar-section">
            <h2 className="chat-sidebar-heading">Hardware</h2>
            <p className="chat-sidebar-body">AZW MINI S Mini PC</p>
            <ul className="chat-sidebar-list">
              <li><strong>CPU:</strong> Intel N150 (4c, 3.6 GHz)</li>
              <li><strong>RAM:</strong> 16 GB DDR4</li>
              <li><strong>Storage:</strong> 512 GB SSD</li>
            </ul>
          </div>
        </div>

        <div className="chat-main">
          {error && (
            <div className="chat-error-banner" role="alert">
              <p>{error}</p>
              {models.length === 0 && (
                <button type="button" className="text-button" onClick={fetchModels}>
                  Try again
                </button>
              )}
              <button type="button" onClick={() => setError('')} aria-label="Dismiss">×</button>
            </div>
          )}

          <div className="messages-box" ref={messagesBoxRef} onScroll={trackScroll} role="log" aria-live="polite" aria-busy={isLoading}>
            {messages.map(message => (
              <div key={message.id} className={`msg msg-${message.role}`}>
                <div className="msg-bubble">{message.content}</div>
                <span className="msg-time">
                  {message.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
            ))}
            {isLoading && (
              <div className="msg msg-assistant">
                <span className="visually-hidden">Writing a reply</span>
                <div className="msg-dots" aria-hidden="true">
                  <span className="dot"></span>
                  <span className="dot"></span>
                  <span className="dot"></span>
                </div>
              </div>
            )}
          </div>

          <form onSubmit={sendMessage} className="chat-form" ref={formRef}>
            <input
              ref={inputRef}
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder="Type your message..."
              aria-label="Message"
              maxLength={MAX_PROMPT}
              className="chat-input-field"
              disabled={models.length === 0}
            />
            {isLoading ? (
              // Its own key: React would otherwise turn this very button into Send during the click
              <button key="stop" type="button" className="chat-send-btn" onClick={() => request.current?.abort()}>
                Stop
              </button>
            ) : (
              <button key="send" type="submit" className="chat-send-btn" disabled={!inputValue.trim() || models.length === 0}>
                Send
              </button>
            )}
          </form>
        </div>
      </div>
    </div>
  );
};

export default LLMChat;
