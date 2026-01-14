const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const redis = require('redis');
const cors = require('cors');
require('dotenv').config();

const app = express();
const server = http.createServer(app);

// Configure CORS for Socket.IO
const io = new Server(server, {
  cors: {
    origin: process.env.CLIENT_URL || "http://localhost:3000",
    methods: ["GET", "POST"],
    credentials: true
  }
});

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// Redis clients for pub/sub pattern
const redisPublisher = redis.createClient({
  url: process.env.REDIS_URL || 'redis://localhost:6379'
});

const redisSubscriber = redis.createClient({
  url: process.env.REDIS_URL || 'redis://localhost:6379'
});

// Connect Redis clients
redisPublisher.connect().catch(console.error);
redisSubscriber.connect().catch(console.error);

// Store active connections in memory (can also use Redis for distributed systems)
const activeUsers = new Map();

// Redis event handlers
redisSubscriber.on('error', (err) => {
  console.error('Redis Subscriber Error:', err);
});

redisPublisher.on('error', (err) => {
  console.error('Redis Publisher Error:', err);
});

// Subscribe to Redis channels for cross-server communication
redisSubscriber.subscribe('chat:messages', (message) => {
  try {
    const data = JSON.parse(message);
    // Broadcast to all connected clients (except sender if needed)
    io.emit('message', data);
  } catch (error) {
    console.error('Error parsing Redis message:', error);
  }
});

redisSubscriber.subscribe('notifications', (message) => {
  try {
    const data = JSON.parse(message);
    // Broadcast notifications to specific users or all users
    if (data.userId) {
      io.to(data.userId).emit('notification', data);
    } else {
      io.emit('notification', data);
    }
  } catch (error) {
    console.error('Error parsing Redis notification:', error);
  }
});

// Socket.IO connection handling
io.on('connection', async (socket) => {
  console.log(`User connected: ${socket.id}`);

  // Handle user joining
  socket.on('join', async (userData) => {
    const { userId, username } = userData;
    socket.userId = userId || socket.id;
    socket.username = username || `User_${socket.id.substring(0, 6)}`;
    
    // Store user in memory
    activeUsers.set(socket.id, {
      userId: socket.userId,
      username: socket.username,
      socketId: socket.id,
      joinedAt: new Date()
    });

    // Join user-specific room
    socket.join(socket.userId);

    // Broadcast user joined event
    const joinMessage = {
      type: 'system',
      message: `${socket.username} joined the chat`,
      timestamp: new Date().toISOString(),
      activeUsers: Array.from(activeUsers.values()).map(u => ({
        userId: u.userId,
        username: u.username
      }))
    };

    // Publish to Redis for other server instances
    await redisPublisher.publish('chat:messages', JSON.stringify(joinMessage));
    
    // Emit to all clients
    io.emit('userJoined', {
      userId: socket.userId,
      username: socket.username,
      activeUsers: Array.from(activeUsers.values()).map(u => ({
        userId: u.userId,
        username: u.username
      }))
    });

    console.log(`${socket.username} (${socket.userId}) joined. Total users: ${activeUsers.size}`);
  });

  // Handle incoming messages
  socket.on('message', async (data) => {
    const messageData = {
      id: `msg_${Date.now()}_${socket.id}`,
      userId: socket.userId || socket.id,
      username: socket.username || `User_${socket.id.substring(0, 6)}`,
      message: data.message,
      timestamp: new Date().toISOString(),
      type: 'user'
    };

    // Publish to Redis for cross-server communication
    await redisPublisher.publish('chat:messages', JSON.stringify(messageData));
    
    // Emit to all connected clients
    io.emit('message', messageData);
    
    console.log(`Message from ${messageData.username}: ${messageData.message}`);
  });

  // Handle private messages
  socket.on('privateMessage', async (data) => {
    const privateMessage = {
      id: `pm_${Date.now()}_${socket.id}`,
      from: socket.userId || socket.id,
      fromUsername: socket.username || `User_${socket.id.substring(0, 6)}`,
      to: data.to,
      message: data.message,
      timestamp: new Date().toISOString(),
      type: 'private'
    };

    // Send to specific user
    io.to(data.to).emit('privateMessage', privateMessage);
    // Also send back to sender for confirmation
    socket.emit('privateMessage', privateMessage);
  });

  // Handle notifications
  socket.on('sendNotification', async (data) => {
    const notification = {
      id: `notif_${Date.now()}_${socket.id}`,
      userId: data.userId || null, // null means broadcast to all
      title: data.title,
      message: data.message,
      type: data.type || 'info',
      timestamp: new Date().toISOString()
    };

    // Publish to Redis
    await redisPublisher.publish('notifications', JSON.stringify(notification));
  });

  // Handle typing indicators
  socket.on('typing', (data) => {
    socket.broadcast.emit('typing', {
      userId: socket.userId,
      username: socket.username,
      isTyping: data.isTyping
    });
  });

  // Handle disconnection
  socket.on('disconnect', async () => {
    const user = activeUsers.get(socket.id);
    if (user) {
      activeUsers.delete(socket.id);
      
      const leaveMessage = {
        type: 'system',
        message: `${user.username} left the chat`,
        timestamp: new Date().toISOString(),
        activeUsers: Array.from(activeUsers.values()).map(u => ({
          userId: u.userId,
          username: u.username
        }))
      };

      // Publish to Redis
      await redisPublisher.publish('chat:messages', JSON.stringify(leaveMessage));
      
      // Broadcast user left event
      io.emit('userLeft', {
        userId: user.userId,
        username: user.username,
        activeUsers: Array.from(activeUsers.values()).map(u => ({
          userId: u.userId,
          username: u.username
        }))
      });

      console.log(`${user.username} disconnected. Total users: ${activeUsers.size}`);
    }
  });
});

// REST API endpoints
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    activeConnections: activeUsers.size
  });
});

app.get('/api/users', (req, res) => {
  res.json({
    users: Array.from(activeUsers.values()).map(u => ({
      userId: u.userId,
      username: u.username,
      joinedAt: u.joinedAt
    })),
    total: activeUsers.size
  });
});

// Start server
const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
  console.log(`📡 WebSocket server ready for connections`);
  console.log(`🔴 Redis connected: ${process.env.REDIS_URL || 'redis://localhost:6379'}`);
});
