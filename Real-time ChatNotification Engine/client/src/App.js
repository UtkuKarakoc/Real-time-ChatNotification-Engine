import React, { useState, useEffect, useRef } from 'react';
import io from 'socket.io-client';
import './App.css';

const SERVER_URL = process.env.REACT_APP_SERVER_URL || 'http://localhost:3001';

function App() {
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);
  const [username, setUsername] = useState('');
  const [message, setMessage] = useState('');
  const [messages, setMessages] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [activeUsers, setActiveUsers] = useState([]);
  const [typingUsers, setTypingUsers] = useState([]);
  const [userId, setUserId] = useState('');
  const messagesEndRef = useRef(null);
  const typingTimeoutRef = useRef(null);

  // Initialize socket connection
  useEffect(() => {
    const newSocket = io(SERVER_URL, {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionAttempts: 5
    });

    newSocket.on('connect', () => {
      console.log('Connected to server');
      setConnected(true);
      const generatedUserId = `user_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      setUserId(generatedUserId);
    });

    newSocket.on('disconnect', () => {
      console.log('Disconnected from server');
      setConnected(false);
    });

    newSocket.on('message', (data) => {
      setMessages(prev => [...prev, data]);
      scrollToBottom();
    });

    newSocket.on('notification', (data) => {
      setNotifications(prev => [...prev, data]);
      // Auto-remove notification after 5 seconds
      setTimeout(() => {
        setNotifications(prev => prev.filter(n => n.id !== data.id));
      }, 5000);
    });

    newSocket.on('userJoined', (data) => {
      setActiveUsers(data.activeUsers);
      if (data.userId !== userId) {
        setMessages(prev => [...prev, {
          type: 'system',
          message: `${data.username} joined the chat`,
          timestamp: new Date().toISOString()
        }]);
      }
    });

    newSocket.on('userLeft', (data) => {
      setActiveUsers(data.activeUsers);
      setMessages(prev => [...prev, {
        type: 'system',
        message: `${data.username} left the chat`,
        timestamp: new Date().toISOString()
      }]);
    });

    newSocket.on('typing', (data) => {
      if (data.isTyping) {
        setTypingUsers(prev => {
          const filtered = prev.filter(u => u.userId !== data.userId);
          return [...filtered, { userId: data.userId, username: data.username }];
        });
      } else {
        setTypingUsers(prev => prev.filter(u => u.userId !== data.userId));
      }
    });

    setSocket(newSocket);

    return () => {
      newSocket.close();
    };
  }, []);

  // Join chat when username is set
  useEffect(() => {
    if (socket && username && userId) {
      socket.emit('join', { userId, username });
    }
  }, [socket, username, userId]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleJoin = (e) => {
    e.preventDefault();
    if (username.trim()) {
      // Username is set, socket will emit join in useEffect
    }
  };

  const handleSendMessage = (e) => {
    e.preventDefault();
    if (message.trim() && socket) {
      socket.emit('message', { message: message.trim() });
      setMessage('');
      // Stop typing indicator
      socket.emit('typing', { isTyping: false });
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }
    }
  };

  const handleTyping = (e) => {
    setMessage(e.target.value);
    if (socket && connected) {
      // Clear existing timeout
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }
      
      // Emit typing indicator
      socket.emit('typing', { isTyping: true });
      
      // Stop typing after 2 seconds of inactivity
      typingTimeoutRef.current = setTimeout(() => {
        socket.emit('typing', { isTyping: false });
      }, 2000);
    }
  };

  const sendNotification = () => {
    if (socket) {
      socket.emit('sendNotification', {
        title: 'Test Notification',
        message: 'This is a test notification from ' + username,
        type: 'info'
      });
    }
  };

  const formatTime = (timestamp) => {
    return new Date(timestamp).toLocaleTimeString();
  };

  if (!username) {
    return (
      <div className="app">
        <div className="join-container">
          <div className="join-card">
            <h1>🚀 Real-time Chat Engine</h1>
            <p>Enter your username to join the chat</p>
            <form onSubmit={handleJoin}>
              <input
                type="text"
                placeholder="Enter your username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="username-input"
                maxLength={20}
                required
              />
              <button type="submit" className="join-button">
                Join Chat
              </button>
            </form>
            <div className={`connection-status ${connected ? 'connected' : 'disconnected'}`}>
              {connected ? '🟢 Connected' : '🔴 Connecting...'}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="app">
      <div className="chat-container">
        <div className="chat-header">
          <div>
            <h1>💬 Real-time Chat</h1>
            <p className="username-display">Logged in as: <strong>{username}</strong></p>
          </div>
          <div className="header-right">
            <div className={`connection-status ${connected ? 'connected' : 'disconnected'}`}>
              {connected ? '🟢 Online' : '🔴 Offline'}
            </div>
            <button onClick={sendNotification} className="notification-btn">
              🔔 Test Notification
            </button>
          </div>
        </div>

        <div className="chat-body">
          <div className="sidebar">
            <h3>👥 Active Users ({activeUsers.length})</h3>
            <div className="users-list">
              {activeUsers.map(user => (
                <div key={user.userId} className="user-item">
                  <span className="user-indicator"></span>
                  {user.username}
                  {user.userId === userId && <span className="you-badge">You</span>}
                </div>
              ))}
            </div>
          </div>

          <div className="messages-container">
            <div className="messages">
              {messages.map((msg, index) => (
                <div key={index} className={`message ${msg.type === 'system' ? 'system-message' : msg.userId === userId ? 'own-message' : 'other-message'}`}>
                  {msg.type !== 'system' && (
                    <div className="message-header">
                      <strong>{msg.username}</strong>
                      <span className="message-time">{formatTime(msg.timestamp)}</span>
                    </div>
                  )}
                  <div className="message-content">{msg.message}</div>
                </div>
              ))}
              {typingUsers.length > 0 && (
                <div className="typing-indicator">
                  {typingUsers.map(user => user.username).join(', ')} {typingUsers.length === 1 ? 'is' : 'are'} typing...
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            <form onSubmit={handleSendMessage} className="message-form">
              <input
                type="text"
                value={message}
                onChange={handleTyping}
                placeholder="Type a message..."
                className="message-input"
                disabled={!connected}
              />
              <button type="submit" className="send-button" disabled={!connected || !message.trim()}>
                Send
              </button>
            </form>
          </div>
        </div>

        <div className="notifications-container">
          {notifications.map(notif => (
            <div key={notif.id} className={`notification ${notif.type}`}>
              <strong>{notif.title}</strong>
              <p>{notif.message}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default App;
