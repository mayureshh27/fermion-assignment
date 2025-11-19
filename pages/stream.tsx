import React, { useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import * as mediasoupClient from 'mediasoup-client';

interface RemotePeer {
    id: string;
    stream: MediaStream;
    consumers: mediasoupClient.types.Consumer[];
}

const StreamPage = () => {
    const socketRef = useRef<Socket | null>(null);
    const deviceRef = useRef<mediasoupClient.types.Device | null>(null);
    const producerTransportRef = useRef<mediasoupClient.types.Transport | null>(null);
    const consumerTransportRef = useRef<mediasoupClient.types.Transport | null>(null);

    const [localStream, setLocalStream] = useState<MediaStream | null>(null);
    const [remotePeers, setRemotePeers] = useState<Map<string, RemotePeer>>(new Map());
    const [status, setStatus] = useState('Disconnected');
    const [error, setError] = useState<string | null>(null);
    const [isAudioMuted, setIsAudioMuted] = useState(false);
    const [isVideoOff, setIsVideoOff] = useState(false);

    const audioProducerRef = useRef<mediasoupClient.types.Producer | null>(null);
    const videoProducerRef = useRef<mediasoupClient.types.Producer | null>(null);

    useEffect(() => {
        const run = async () => {
            try {
                socketRef.current = io();
                setStatus('Connecting...');

                socketRef.current.on('connect', async () => {
                    setStatus('Connected');
                    setError(null);
                    await joinRoom();
                });

                socketRef.current.on('disconnect', () => {
                    setStatus('Disconnected');
                    setError('Connection lost. Please refresh.');
                });

                socketRef.current.on('newProducer', async ({ producerId, kind }: { producerId: string; kind: string }) => {
                    console.log(`New ${kind} producer:`, producerId);
                    await consume(producerId);
                });

                socketRef.current.on('producerClosed', ({ producerId }: { producerId: string }) => {
                    console.log('Producer closed:', producerId);
                    // Clean up remote peer streams when producer closes
                    setRemotePeers(prev => {
                        const newPeers = new Map(prev);
                        for (const [peerId, peer] of newPeers.entries()) {
                            peer.consumers = peer.consumers.filter(c => c.producerId !== producerId);
                            if (peer.consumers.length === 0) {
                                newPeers.delete(peerId);
                            }
                        }
                        return newPeers;
                    });
                });

                socketRef.current.on('connect_error', (err) => {
                    setError(`Connection error: ${err.message}`);
                    setStatus('Error');
                });

            } catch (err: any) {
                setError(`Failed to initialize: ${err.message}`);
                setStatus('Error');
            }
        };

        run();

        return () => {
            if (localStream) {
                localStream.getTracks().forEach(track => track.stop());
            }
            socketRef.current?.disconnect();
        };
    }, []);

    const joinRoom = async () => {
        if (!socketRef.current) return;

        try {
            // 1. Get Router Capabilities
            socketRef.current.emit('getRouterRtpCapabilities', async (rtpCapabilities: mediasoupClient.types.RtpCapabilities) => {
                deviceRef.current = new mediasoupClient.Device();
                await deviceRef.current.load({ routerRtpCapabilities: rtpCapabilities });

                // 2. Create Producer Transport
                await createProducerTransport();

                // 3. Create Consumer Transport
                await createConsumerTransport();

                // 4. Get existing producers
                socketRef.current?.emit('getProducers', (producersList: Array<{ id: string; kind: string }>) => {
                    console.log('Existing producers:', producersList);
                    producersList.forEach(({ id }) => consume(id));
                });
            });
        } catch (err: any) {
            setError(`Join room failed: ${err.message}`);
        }
    };

    const createProducerTransport = async () => {
        if (!socketRef.current || !deviceRef.current) return;

        return new Promise<void>((resolve, reject) => {
            socketRef.current?.emit('createWebRtcTransport', { sender: true }, async ({ params, error }: any) => {
                if (error) {
                    setError(`Transport creation failed: ${error}`);
                    reject(error);
                    return;
                }

                producerTransportRef.current = deviceRef.current!.createSendTransport(params);

                producerTransportRef.current.on('connect', async ({ dtlsParameters }, callback, errback) => {
                    try {
                        socketRef.current?.emit('transport-connect', {
                            transportId: producerTransportRef.current?.id,
                            dtlsParameters,
                        });
                        callback();
                    } catch (err: any) {
                        errback(err);
                    }
                });

                producerTransportRef.current.on('produce', async ({ kind, rtpParameters, appData }, callback, errback) => {
                    try {
                        socketRef.current?.emit('transport-produce', {
                            transportId: producerTransportRef.current?.id,
                            kind,
                            rtpParameters,
                            appData,
                        }, ({ id, error }: any) => {
                            if (error) {
                                errback(new Error(error));
                            } else {
                                callback({ id });
                            }
                        });
                    } catch (err: any) {
                        errback(err);
                    }
                });

                await produce();
                resolve();
            });
        });
    };

    const createConsumerTransport = async () => {
        if (!socketRef.current || !deviceRef.current) return;

        socketRef.current.emit('createWebRtcTransport', { sender: false }, async ({ params, error }: any) => {
            if (error) {
                setError(`Consumer transport failed: ${error}`);
                return;
            }

            consumerTransportRef.current = deviceRef.current!.createRecvTransport(params);

            consumerTransportRef.current.on('connect', async ({ dtlsParameters }, callback, errback) => {
                try {
                    socketRef.current?.emit('transport-connect', {
                        transportId: consumerTransportRef.current?.id,
                        dtlsParameters,
                    });
                    callback();
                } catch (err: any) {
                    errback(err);
                }
            });
        });
    };

    const produce = async () => {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
            setLocalStream(stream);
            setError(null);

            // Produce video
            const videoTrack = stream.getVideoTracks()[0];
            const videoProducer = await producerTransportRef.current?.produce({ track: videoTrack });
            videoProducerRef.current = videoProducer || null;

            // Produce audio
            const audioTrack = stream.getAudioTracks()[0];
            const audioProducer = await producerTransportRef.current?.produce({ track: audioTrack });
            audioProducerRef.current = audioProducer || null;

        } catch (err: any) {
            setError(`Media access denied: ${err.message}`);
            console.error('Publish error:', err);
        }
    };

    const consume = async (producerId: string) => {
        if (!socketRef.current || !deviceRef.current || !consumerTransportRef.current) return;

        const { rtpCapabilities } = deviceRef.current;

        socketRef.current.emit('transport-consume', {
            transportId: consumerTransportRef.current.id,
            producerId,
            rtpCapabilities,
        }, async ({ params, error }: any) => {
            if (error) {
                console.error('Consume error:', error);
                return;
            }

            const consumer = await consumerTransportRef.current?.consume({
                id: params.id,
                producerId: params.producerId,
                kind: params.kind,
                rtpParameters: params.rtpParameters,
            });

            if (!consumer) return;

            const { track } = consumer;

            // Group consumers by producer peer (not by producerId)
            setRemotePeers(prev => {
                const newPeers = new Map(prev);

                // Use producerId as a simple peer identifier (in reality you'd track this better)
                const peerId = producerId;
                const existingPeer = newPeers.get(peerId);

                if (existingPeer) {
                    // Add track to existing stream
                    existingPeer.stream.addTrack(track);
                    existingPeer.consumers.push(consumer);
                } else {
                    // Create new peer with stream
                    const stream = new MediaStream([track]);
                    newPeers.set(peerId, {
                        id: peerId,
                        stream,
                        consumers: [consumer],
                    });
                }

                return newPeers;
            });

            socketRef.current?.emit('consumer-resume', { consumerId: params.id });
        });
    };

    const toggleAudio = () => {
        if (audioProducerRef.current) {
            if (isAudioMuted) {
                audioProducerRef.current.resume();
            } else {
                audioProducerRef.current.pause();
            }
            setIsAudioMuted(!isAudioMuted);
        }
    };

    const toggleVideo = () => {
        if (videoProducerRef.current) {
            if (isVideoOff) {
                videoProducerRef.current.resume();
            } else {
                videoProducerRef.current.pause();
            }
            setIsVideoOff(!isVideoOff);
        }
    };

    return (
        <div className="min-h-screen bg-gradient-to-br from-gray-900 via-gray-800 to-gray-900 text-white p-8">
            <div className="max-w-7xl mx-auto">
                <h1 className="text-4xl font-bold mb-2 bg-gradient-to-r from-blue-400 to-purple-500 text-transparent bg-clip-text">
                    WebRTC Stream Room
                </h1>

                <div className="mb-6 flex items-center gap-4">
                    <div className="flex items-center gap-2">
                        <span className="text-gray-400">Status:</span>
                        <span className={`font-semibold px-3 py-1 rounded-full text-sm ${status === 'Connected' ? 'bg-green-500/20 text-green-400' :
                                status === 'Error' ? 'bg-red-500/20 text-red-400' :
                                    'bg-yellow-500/20 text-yellow-400'
                            }`}>
                            {status === 'Connected' && '🟢'}
                            {status === 'Disconnected' && '🔴'}
                            {status === 'Connecting...' && '🟡'}
                            {status === 'Error' && '⚠️'}
                            {' '}{status}
                        </span>
                    </div>

                    {error && (
                        <div className="bg-red-500/20 border border-red-500/50 text-red-400 px-4 py-2 rounded-lg text-sm">
                            {error}
                        </div>
                    )}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    {/* Local Stream */}
                    <div className="bg-gray-800/50 backdrop-blur-sm p-6 rounded-xl border border-gray-700">
                        <div className="flex items-center justify-between mb-4">
                            <h2 className="text-2xl font-semibold flex items-center gap-2">
                                <span className="text-blue-400">📹</span> Your Stream
                            </h2>
                            <div className="flex gap-2">
                                <button
                                    onClick={toggleAudio}
                                    className={`px-3 py-2 rounded-lg font-medium transition ${isAudioMuted ? 'bg-red-500 hover:bg-red-600' : 'bg-gray-700 hover:bg-gray-600'
                                        }`}
                                    disabled={!localStream}
                                >
                                    {isAudioMuted ? '🔇 Unmute' : '🔊 Mute'}
                                </button>
                                <button
                                    onClick={toggleVideo}
                                    className={`px-3 py-2 rounded-lg font-medium transition ${isVideoOff ? 'bg-red-500 hover:bg-red-600' : 'bg-gray-700 hover:bg-gray-600'
                                        }`}
                                    disabled={!localStream}
                                >
                                    {isVideoOff ? '📷 Enable' : '📹 Disable'}
                                </button>
                            </div>
                        </div>
                        {localStream ? (
                            <video
                                ref={video => {
                                    if (video) video.srcObject = localStream;
                                }}
                                autoPlay
                                muted
                                playsInline
                                className="w-full rounded-lg bg-black shadow-2xl"
                            />
                        ) : (
                            <div className="w-full aspect-video bg-gray-900 rounded-lg flex items-center justify-center text-gray-500">
                                <div className="text-center">
                                    <div className="text-4xl mb-2">📹</div>
                                    <div>Waiting for camera...</div>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Remote Streams */}
                    {Array.from(remotePeers.values()).map((peer) => (
                        <div key={peer.id} className="bg-gray-800/50 backdrop-blur-sm p-6 rounded-xl border border-gray-700">
                            <h2 className="text-2xl font-semibold mb-4 flex items-center gap-2">
                                <span className="text-purple-400">👥</span> Remote Peer
                                <span className="text-xs text-gray-500">({peer.id.slice(0, 8)})</span>
                            </h2>
                            <video
                                ref={video => {
                                    if (video) video.srcObject = peer.stream;
                                }}
                                autoPlay
                                playsInline
                                className="w-full rounded-lg bg-black shadow-2xl"
                            />
                        </div>
                    ))}

                    {remotePeers.size === 0 && localStream && (
                        <div className="bg-gray-800/50 backdrop-blur-sm p-6 rounded-xl border border-gray-700 border-dashed">
                            <div className="aspect-video flex items-center justify-center text-gray-500">
                                <div className="text-center">
                                    <div className="text-4xl mb-2">⏳</div>
                                    <div>Waiting for other peers to join...</div>
                                    <div className="text-sm mt-2">Open this page in another tab/window</div>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

export default StreamPage;
