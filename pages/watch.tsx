import React, { useEffect, useState } from 'react';
import ReactPlayer from 'react-player';

const WatchPage = () => {
    const [isMounted, setIsMounted] = useState(false);
    const [isStreamLive, setIsStreamLive] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [isLoading, setIsLoading] = useState(true);

    useEffect(() => {
        setIsMounted(true);

        // Check if HLS stream is available
        const checkStream = async () => {
            try {
                const response = await fetch('/hls/stream.m3u8');
                if (response.ok) {
                    setIsStreamLive(true);
                    setError(null);
                } else {
                    setIsStreamLive(false);
                    setError('Stream not available. Make sure someone is streaming on /stream page.');
                }
            } catch (err) {
                setIsStreamLive(false);
                setError('Unable to connect to stream. Server might be down.');
            } finally {
                setIsLoading(false);
            }
        };

        checkStream();

        // Re-check every 5 seconds
        const interval = setInterval(checkStream, 5000);

        return () => clearInterval(interval);
    }, []);

    if (!isMounted) return null;

    return (
        <div className="min-h-screen bg-gradient-to-br from-gray-900 via-gray-800 to-gray-900 text-white p-8">
            <div className="max-w-6xl mx-auto">
                <div className="mb-8">
                    <h1 className="text-4xl font-bold mb-3 bg-gradient-to-r from-purple-400 to-pink-500 text-transparent bg-clip-text">
                        Live Stream Viewer
                    </h1>

                    <div className="flex items-center gap-4">
                        {isLoading ? (
                            <span className="bg-yellow-500/20 text-yellow-400 px-3 py-1 rounded-full text-sm font-semibold">
                                🔄 Checking stream...
                            </span>
                        ) : isStreamLive ? (
                            <span className="bg-red-500/20 text-red-400 px-3 py-1 rounded-full text-sm font-semibold animate-pulse">
                                🔴 LIVE
                            </span>
                        ) : (
                            <span className="bg-gray-500/20 text-gray-400 px-3 py-1 rounded-full text-sm font-semibold">
                                ⚫ Offline
                            </span>
                        )}
                    </div>
                </div>

                {error && (
                    <div className="mb-6 bg-yellow-500/10 border border-yellow-500/30 rounded-xl p-4">
                        <div className="flex items-start gap-3">
                            <span className="text-2xl">ℹ️</span>
                            <div>
                                <div className="font-semibold text-yellow-300 mb-1">Stream Not Available</div>
                                <div className="text-yellow-200/80 text-sm">{error}</div>
                                <div className="text-yellow-200/60 text-sm mt-2">
                                    → Open <a href="/stream" className="underline hover:text-yellow-100">/stream</a> in another tab to start broadcasting
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                <div className="bg-gray-800/50 backdrop-blur-sm rounded-xl overflow-hidden shadow-2xl border border-gray-700">
                    <div className="w-full aspect-video bg-black relative">
                        {isStreamLive ? (
                            <ReactPlayer
                                url="/hls/stream.m3u8"
                                playing
                                controls
                                width="100%"
                                height="100%"
                                config={{
                                    file: {
                                        forceHLS: true,
                                        hlsOptions: {
                                            enableWorker: true,
                                            maxBufferLength: 10,
                                            maxMaxBufferLength: 20,
                                        }
                                    }
                                }}
                                onError={(e) => {
                                    console.error('Player error:', e);
                                    setError('Playback error. Stream might have ended.');
                                }}
                                onReady={() => {
                                    console.log('Player ready');
                                }}
                            />
                        ) : (
                            <div className="absolute inset-0 flex items-center justify-center">
                                <div className="text-center">
                                    <div className="text-6xl mb-4">📺</div>
                                    <div className="text-xl text-gray-400 mb-2">No Stream Available</div>
                                    <div className="text-sm text-gray-500">
                                        Start streaming from the <a href="/stream" className="text-purple-400 hover:text-purple-300 underline">/stream</a> page
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>

                    <div className="p-4 bg-gray-900/50 border-t border-gray-700">
                        <div className="flex items-center justify-between text-sm">
                            <div className="text-gray-400">
                                <span className="font-semibold text-gray-300">HLS Stream</span> • Expected latency: 10-20 seconds
                            </div>
                            <div className="text-gray-500">
                                Powered by FFMPEG + Mediasoup
                            </div>
                        </div>
                    </div>
                </div>

                <div className="mt-6 bg-blue-500/10 border border-blue-500/30 rounded-xl p-4">
                    <div className="flex items-start gap-3">
                        <span className="text-xl">💡</span>
                        <div className="text-sm text-blue-200/80">
                            <div className="font-semibold text-blue-300 mb-1">About HLS Streaming</div>
                            <div>
                                This page consumes the WebRTC stream from <code className="bg-blue-500/20 px-1 rounded">/stream</code> that's been
                                transcoded to HLS format using FFMPEG. HLS provides better browser compatibility and scalability for viewers,
                                but comes with higher latency compared to direct WebRTC.
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default WatchPage;
