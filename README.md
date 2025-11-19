# Fermion Backend Assignment - WebRTC to HLS Streaming

A production-grade full-stack application that demonstrates WebRTC peer-to-peer streaming with HLS transcoding for live playback.

## 🎯 What This Does

- **`/stream` page**: WebRTC-based video conferencing where multiple users can join and see each other in real-time
- **`/watch` page**: Live HLS playback of the WebRTC streams, transcoded via FFMPEG
- **Technologies**: Next.js, TypeScript, Mediasoup (SFU), FFMPEG, Socket.io

## 🏗️ Architecture

```
┌─────────────┐         ┌──────────────┐         ┌─────────────┐
│  Browser 1  │◄───────►│              │◄───────►│  Browser 2  │
│  /stream    │  WebRTC │   Mediasoup  │  WebRTC │  /stream    │
└─────────────┘         │     SFU      │         └─────────────┘
                        │              │
                        └──────┬───────┘
                               │ RTP Stream
                               ▼
                        ┌──────────────┐
                        │    FFMPEG    │
                        │  Transcoder  │
                        └──────┬───────┘
                               │ HLS Output
                               ▼
                        ┌──────────────┐
                        │  /hls/*.m3u8 │
                        │  /hls/*.ts   │
                        └──────┬───────┘
                               │
                               ▼
                        ┌─────────────┐
                        │  Browser 3  │
                        │   /watch    │
                        └─────────────┘
```

## 📋 Prerequisites

- **Node.js** 18+ and npm
- **Git** for cloning the repository

FFMPEG is **automatically included** via `ffmpeg-static` package, no manual installation needed!

## 🚀 Setup & Installation

### 1. Install Dependencies

```bash
npm install
```

This will install all required packages including:
- `mediasoup` - WebRTC SFU server
- `mediasoup-client` - WebRTC client
- `express` & `socket.io` - Server and WebSocket communication
- `fluent-ffmpeg` & `ffmpeg-static` - HLS transcoding
- `next.js`, `react`, `react-player` - Frontend framework
- `tsx` - TypeScript execution

### 2. Start the Development Server

```bash
npm run dev
```

The server will start on **http://localhost:3000**

You should see:
```
🚀 Server ready on http://localhost:3000
📺 Stream page: http://localhost:3000/stream
👀 Watch page: http://localhost:3000/watch
Mediasoup worker started [pid:XXXXX]
```

## 🎮 Usage

### Testing the Full Flow

1. **Open Stream Page (User 1)**
   - Navigate to http://localhost:3000/stream
   - Allow camera and microphone permissions
   - You'll see your local video stream

2. **Open Stream Page (User 2)**
   - Open http://localhost:3000/stream in a **new incognito window** or different browser
   - Allow camera and microphone permissions
   - Both users should now see each other's streams

3. **Open Watch Page (Viewer)**
   - Navigate to http://localhost:3000/watch
   - You'll see the live HLS stream of the WebRTC room
   - Expected latency: 10-20 seconds (typical for HLS)

### Controls on /stream Page

- **🔊 Mute / 🔇 Unmute**: Toggle your microphone
- **📹 Disable / 📷 Enable**: Toggle your camera

## 📁 Project Structure

```
fermion-app/
├── server.ts                 # Custom Next.js server with Mediasoup + FFMPEG
├── pages/
│   ├── stream.tsx           # WebRTC streaming interface
│   └── watch.tsx            # HLS playback page
├── utils/
│   ├── logger.ts            # Logging utility
│   └── ffmpeg-helper.ts     # FFMPEG/HLS helper functions
├── types/
│   └── index.ts             # Shared TypeScript interfaces
├── public/
│   └── hls/                 # HLS output directory (auto-generated)
│       ├── stream.m3u8      # HLS playlist
│       ├── input.sdp        # SDP for FFMPEG
│       └── segment_*.ts     # Video segments
└── package.json
```

## 🔧 Technical Details

### Mediasoup Configuration

- **RTC Port Range**: 2000-2100 (for local development)
- **Codecs**: VP8 (video), Opus (audio)
- **Transport**: WebRTC with ICE/DTLS

### FFMPEG HLS Settings

- **Codec**: H.264 (libx264)
- **Preset**: ultrafast (for low latency)
- **Segment Length**: 2 seconds
- **Playlist Size**: 10 segments
- **Bitrate**: 1500 kbps

### Why These Choices?

- **Mediasoup**: Production-grade SFU, used by companies like Discord
- **VP8**: Good balance of quality and browser support
- **FFMPEG HLS**: Standard for adaptive bitrate streaming, works on all browsers
- **PlainTransport**: Extracts RTP from Mediasoup for FFMPEG consumption

## 🐛 Troubleshooting

### "Cannot access camera/microphone"

- Ensure HTTPS or localhost (browsers require secure context for media devices)
- Check browser permissions for camera/microphone access
- Try a different browser (Chrome/Edge recommended)

### HLS stream not playing on /watch

- Make sure at least one user is streaming on `/stream`
- Check that `public/hls/stream.m3u8` file exists
- Look for FFMPEG errors in server console
- Wait 5-10 seconds after starting stream for HLS segments to generate

### "Worker died" or Mediasoup errors

- Check that ports 2000-2100 are not blocked by firewall
- Ensure no other Mediasoup instances are running
- Restart the server with `npm run dev`

### High latency on /watch page

- This is expected! HLS typically has 10-20 second latency
- For production, consider LL-HLS (Low-Latency HLS) or WebRTC-based viewing
- Trade-off: HLS = higher latency but better scalability and browser support

## 🎯 Production Considerations

For deploying to production, consider:

1. **Environment Variables**: 
   - Configure announced IP for server
   - Set production media ports
   - Add authentication/authorization

2. **Scaling**:
   - Multiple Mediasoup workers for CPU distribution
   - Redis for distributed state management
   - CDN for HLS segment delivery

3. **Security**:
   - HTTPS required for WebRTC
   - Room-based permissions
   - Rate limiting on Socket.io connections

4. **Monitoring**:
   - Track active peers and streams
   - Monitor FFMPEG process health
   - Log bandwidth and quality metrics

## 📚 Key Learnings

This implementation demonstrates:

- ✅ Custom Next.js server integration
- ✅ Mediasoup SFU for WebRTC routing
- ✅ PlainTransport for RTP extraction
- ✅ FFMPEG transcoding pipeline
- ✅ Socket.io for real-time signaling
- ✅ TypeScript for type safety
- ✅ Proper state management and cleanup

## 🤝 Interview Prep

Be ready to discuss:

- Why Mediasoup over other SFUs (Janus, LiveKit)
- HLS vs DASH vs WebRTC for streaming
- Node.js event loop and async patterns
- Scaling strategies for 1000+ viewers
- WebRTC basics (ICE, DTLS, SDP, RTP)

---

Built for the Fermion Backend Assignment 🚀
