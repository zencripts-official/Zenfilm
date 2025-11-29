const express = require('express');
const app = express();
const http = require('http').createServer(app);
const io = require('socket.io')(http, {
    cors: { origin: "*" },    // Allow all connections
    pingTimeout: 60000        // Keep connection stable
});
const multer = require('multer');
const path = require('path');
const fs = require('fs');

// ==========================================
// 1. SYSTEM CONFIGURATION
// ==========================================

// Storage: Always save as 'current_movie.mp4' to save space
const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, __dirname),
    filename: (req, file, cb) => cb(null, 'current_movie.mp4')
});
const upload = multer({ storage: storage });

// Serve static files (HTML, CSS, JS)
app.use(express.static(__dirname));

// ==========================================
// 2. GLOBAL VIDEO STATE (The Brain)
// ==========================================
let videoState = {
    isPlaying: false,
    currentTime: 0,
    lastUpdated: Date.now()
};

// ==========================================
// 3. REAL-TIME LOG INTERCEPTOR (Hacker Mode)
// ==========================================
// Capture console.logs and send them to Admin Panel
const originalLog = console.log;
console.log = function(...args) {
    originalLog.apply(console, args);
    const logMsg = args.map(a => (typeof a === 'object' ? JSON.stringify(a) : a)).join(' ');
    // Send to Admin Panel
    io.emit('server-log', `> ${logMsg}`);
};

// ==========================================
// 4. SERVER ROUTES
// ==========================================

// Route: Upload & Reset
app.post('/upload', upload.single('videoFile'), (req, res) => {
    if(req.file) {
        console.log(`[System] New Upload: ${req.file.originalname}`);
        console.log(`[System] Size: ${(req.file.size / (1024*1024)).toFixed(2)} MB`);
    }

    // RESET STATE: Start fresh
    videoState = { isPlaying: false, currentTime: 0, lastUpdated: Date.now() };

    // Notify all users to reload
    io.emit('video-changed', { url: '/current_movie.mp4?t=' + Date.now() });

    res.redirect('/admin.html');
});

// Route: Stream Video
app.get('/video', (req, res) => {
    const p = path.join(__dirname, 'current_movie.mp4');
    if (fs.existsSync(p)) res.sendFile(p);
    else res.status(404).send("No movie uploaded.");
});

// ==========================================
// 5. SOCKET.IO LOGIC (Fast Sync Engine)
// ==========================================
io.on('connection', (socket) => {
    const userId = socket.id.substring(0, 5);
    console.log(`[Connect] New User: ${userId}`);

    // A. INSTANT SYNC (Late Joiner Logic)
    let projectedTime = videoState.currentTime;
    if (videoState.isPlaying) {
        projectedTime += (Date.now() - videoState.lastUpdated) / 1000;
    }
    // Send State ONLY to new user
    socket.emit('sync-update', { isPlaying: videoState.isPlaying, currentTime: projectedTime });

    // B. HANDLE USER ACTIONS (Play/Pause/Seek)
    socket.on('sync-action', (data) => {
        // Update Server State
        videoState.isPlaying = data.isPlaying;
        videoState.currentTime = data.currentTime;
        videoState.lastUpdated = Date.now();

        // Broadcast to EVERYONE ELSE (Fastest method)
        socket.broadcast.emit('sync-update', data);

        // Log for Admin
        const action = data.isPlaying ? "PLAY" : "PAUSE";
        console.log(`[Action] ${userId} triggered ${action} at ${Math.floor(data.currentTime)}s`);
    });

    // C. CHAT RELAY
    socket.on('chat-msg', (msg) => {
        io.emit('chat-msg', msg); // Send to everyone
        console.log(`[Chat] ${userId}: "${msg}"`);
    });

    socket.on('disconnect', () => {
        console.log(`[Disconnect] User left: ${userId}`);
    });
});

// ==========================================
// 6. SYSTEM MONITOR (For Admin Dashboard)
// ==========================================
// Runs every 2 seconds to update Admin UI
setInterval(() => {
    // 1. Real Active Users
    const userCount = io.engine.clientsCount;
    
    // 2. Real RAM Usage (MB)
    const usedMem = process.memoryUsage().rss / (1024 * 1024);
    
    // 3. Real Storage Check
    let movieSize = "Empty";
    try {
        const stats = fs.statSync(path.join(__dirname, 'current_movie.mp4'));
        movieSize = (stats.size / (1024 * 1024)).toFixed(1) + " MB";
    } catch(e) {}

    // Send Data to Admin
    io.emit('server-stats', {
        users: userCount,
        ram: usedMem.toFixed(1),
        storage: movieSize
    });
}, 2000);

// ==========================================
// 7. START SERVER
// ==========================================
const PORT = 3000;
http.listen(PORT, () => {
    console.log('---------------------------------------');
    console.log(`🚀 SYSTEM ONLINE @ PORT ${PORT}`);
    console.log(`🌐 Player: http://localhost:${PORT}`);
    console.log(`🛠️ Admin:  http://localhost:${PORT}/admin.html`);
    console.log('---------------------------------------');
});
