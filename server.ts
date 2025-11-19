import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import * as mediasoup from 'mediasoup';
import next from 'next';
import * as path from 'path';
import * as fs from 'fs';

import ffmpeg from 'fluent-ffmpeg';
import ffmpegStatic from 'ffmpeg-static';
import { logger } from './utils/logger';
import { ensureHLSDirectory, clearHLSDirectory } from './utils/ffmpeg-helper';

if (ffmpegStatic) {
    ffmpeg.setFfmpegPath(ffmpegStatic);
}

const dev = process.env.NODE_ENV !== 'production';
const app = next({ dev });
const handle = app.getRequestHandler();

const port = 3000;
const HLS_PATH = path.join(process.cwd(), 'public', 'hls');

// Type definitions
interface PeerState {
    transports: mediasoup.types.Transport[];
    producers: mediasoup.types.Producer[];
    consumers: mediasoup.types.Consumer[];
}

interface FFMPEGRecording {
    producerId: string;
    process: any;
    plainTransport: mediasoup.types.PlainTransport;
    isActive: boolean;
}

(async () => {
    try {
        await app.prepare();
        const expressApp = express();
        const server = createServer(expressApp);
        const io = new Server(server, {
            cors: {
                origin: '*',
            }
        });

        // Ensure HLS directory exists
        ensureHLSDirectory(HLS_PATH);
        clearHLSDirectory(HLS_PATH);
        logger.info('HLS directory ready:', HLS_PATH);

        // Serve static files for HLS
        expressApp.use('/hls', express.static(HLS_PATH));

        // Mediasoup Worker
        let worker: mediasoup.types.Worker;

        const createWorker = async () => {
            worker = await mediasoup.createWorker({
                logLevel: 'warn',
                rtcMinPort: 2000,
                rtcMaxPort: 2100,
            });
            logger.info(`Mediasoup worker started [pid:${worker.pid}]`);

            worker.on('died', () => {
                logger.error('Mediasoup worker died, exiting in 2 seconds... [pid:%d]', worker.pid);
                setTimeout(() => process.exit(1), 2000);
            });

            return worker;
        };

        worker = await createWorker();

        // MediaCodecs
        const mediaCodecs: mediasoup.types.RtpCodecCapability[] = [
            {
                kind: 'audio',
                mimeType: 'audio/opus',
                clockRate: 48000,
                channels: 2,
                preferredPayloadType: 111,
            },
            {
                kind: 'video',
                mimeType: 'video/VP8',
                clockRate: 90000,
                parameters: {
                    'x-google-start-bitrate': 1000,
                },
                preferredPayloadType: 96,
            },
        ];

        let router: mediasoup.types.Router;

        // State management
        const peers = new Map<string, PeerState>();
        const recordings = new Map<string, FFMPEGRecording>();
        let activeVideoProducer: mediasoup.types.Producer | null = null;

        const startRecord = async (producer: mediasoup.types.Producer) => {
    if (producer.kind !== 'video') {
        logger.debug('Skipping non-video producer');
        return;
    }

    if (activeVideoProducer && activeVideoProducer.id !== producer.id) {
        logger.warn('Already recording another stream');
        return;
    }

    activeVideoProducer = producer;
    logger.info(`Starting HLS transcoding for producer ${producer.id}`);

    try {
        const plainTransport = await router.createPlainTransport({
            listenIp: { ip: '127.0.0.1', announcedIp: undefined },
            rtcpMux: false,
            comedia: false,
        });

        await plainTransport.connect({
            ip: '127.0.0.1',
            port: 5004,
            rtcpPort: 5005,
        });

        const consumer = await plainTransport.consume({
            producerId: producer.id,
            rtpCapabilities: router.rtpCapabilities,
            paused: false,
        });

        // Generate SDP (Absolute path is fine here because it's an Input file)
        const sdpContent = generateSDP(
            plainTransport.tuple.localPort,
            consumer.rtpParameters
        );
        const sdpPath = path.join(HLS_PATH, 'input.sdp');
        fs.writeFileSync(sdpPath, sdpContent);
        
        // Input path needs forward slashes for Windows FFmpeg
        const sdpPathNormalized = sdpPath.replace(/\\/g, '/');

        // --- FIX: USE RELATIVE PATHS FOR OUTPUT ---
        // This avoids the "D:" drive letter confusion in FFmpeg arguments
        const hlsOutputPath = './public/hls/stream.m3u8';
        const hlsSegmentPath = './public/hls/stream_%03d.ts';

        logger.info('Starting FFMPEG with output:', hlsOutputPath);

        const ffmpegProcess = ffmpeg()
            .input(sdpPathNormalized)
            .inputOptions([
                '-protocol_whitelist', 'file,udp,rtp',
                '-re',
            ])
            .outputOptions([
                '-c:v', 'libx264',
                '-preset', 'ultrafast',
                '-tune', 'zerolatency',
                '-b:v', '1500k',
                '-maxrate', '1500k',
                '-bufsize', '3000k',
                '-g', '60',
                '-sc_threshold', '0',
                '-f', 'hls',
                '-hls_time', '2',
                '-hls_list_size', '10',
                '-hls_flags', 'delete_segments+append_list',
                '-hls_segment_filename', hlsSegmentPath // passing relative path
            ])
            .output(hlsOutputPath) // passing relative path
            .on('start', (commandLine) => {
                logger.info('FFMPEG started:', commandLine);
            })
            .on('error', (err, stdout, stderr) => {
                if (err.message.includes('SIGKILL')) return;
                logger.error('FFMPEG error:', err.message);
                
                recordings.delete(producer.id);
                plainTransport.close();
                consumer.close();

                if (activeVideoProducer?.id === producer.id) {
                    activeVideoProducer = null;
                }
            })
            .on('end', () => {
                logger.info('FFMPEG transcoding ended');
                recordings.delete(producer.id);
                if (activeVideoProducer?.id === producer.id) {
                    activeVideoProducer = null;
                }
            });

        ffmpegProcess.run();

        recordings.set(producer.id, {
            producerId: producer.id,
            process: ffmpegProcess,
            plainTransport,
            isActive: true,
        });

        producer.on('transportclose', () => {
            logger.info('Producer transport closed, stopping recording');
            ffmpegProcess.kill('SIGKILL');
            plainTransport.close();
            recordings.delete(producer.id);
            if (activeVideoProducer?.id === producer.id) {
                activeVideoProducer = null;
            }
        });

    } catch (error) {
        logger.error('Failed to start recording:', error);
        if (activeVideoProducer?.id === producer.id) {
            activeVideoProducer = null;
        }
    }
};

        const generateSDP = (port: number, rtpParameters: mediasoup.types.RtpParameters): string => {
            const codec = rtpParameters.codecs[0];
            const payloadType = codec.payloadType;

            return [
                'v=0',
                'o=- 0 0 IN IP4 127.0.0.1',
                's=Mediasoup Stream',
                'c=IN IP4 127.0.0.1',
                't=0 0',
                `m=video ${port} RTP/AVP ${payloadType}`,
                `a=rtpmap:${payloadType} ${codec.mimeType.split('/')[1]}/${codec.clockRate}`,
                'a=recvonly',
            ].join('\n');
        };

        io.on('connection', async (socket) => {
            logger.info(`Client connected [id:${socket.id}]`);
            peers.set(socket.id, { transports: [], producers: [], consumers: [] });

            socket.on('disconnect', () => {
                logger.info(`Client disconnected [id:${socket.id}]`);
                const peer = peers.get(socket.id);

                if (peer) {
                    // Close all transports
                    peer.transports.forEach((t) => t.close());

                    // Stop any recordings from this peer
                    peer.producers.forEach((p) => {
                        const recording = recordings.get(p.id);
                        if (recording) {
                            recording.process.kill('SIGKILL');
                            recording.plainTransport.close();
                            recordings.delete(p.id);
                        }
                    });
                }

                peers.delete(socket.id);
            });

            socket.on('getRouterRtpCapabilities', async (callback) => {
                try {
                    if (!router) {
                        router = await worker.createRouter({ mediaCodecs });
                        logger.info('Router created');
                    }
                    callback(router.rtpCapabilities);
                } catch (error) {
                    logger.error('Error getting router capabilities:', error);
                    callback({ error: 'Failed to get router capabilities' });
                }
            });

            socket.on('createWebRtcTransport', async ({ sender }, callback) => {
                try {
                    const webRtcTransport_options = {
                        listenIps: [
                            {
                                ip: '0.0.0.0',
                                announcedIp: '127.0.0.1',
                            }
                        ],
                        enableUdp: true,
                        enableTcp: true,
                        preferUdp: true,
                    };

                    const transport = await router.createWebRtcTransport(webRtcTransport_options);
                    logger.debug(`WebRTC Transport created [id:${transport.id}, sender:${sender}]`);

                    transport.on('dtlsstatechange', (dtlsState) => {
                        if (dtlsState === 'closed') {
                            transport.close();
                        }
                    });

                    const peer = peers.get(socket.id);
                    if (peer) {
                        peer.transports.push(transport);
                    }

                    callback({
                        params: {
                            id: transport.id,
                            iceParameters: transport.iceParameters,
                            iceCandidates: transport.iceCandidates,
                            dtlsParameters: transport.dtlsParameters,
                        }
                    });
                } catch (error) {
                    logger.error('Error creating WebRTC transport:', error);
                    callback({ error: 'Failed to create transport' });
                }
            });

            socket.on('transport-connect', async ({ transportId, dtlsParameters }) => {
                try {
                    const peer = peers.get(socket.id);
                    const transport = peer?.transports.find((t) => t.id === transportId);

                    if (transport) {
                        await transport.connect({ dtlsParameters });
                        logger.debug(`Transport connected [id:${transportId}]`);
                    }
                } catch (error) {
                    logger.error('Error connecting transport:', error);
                }
            });

            socket.on('transport-produce', async ({ transportId, kind, rtpParameters, appData }, callback) => {
                try {
                    const peer = peers.get(socket.id);
                    const transport = peer?.transports.find((t) => t.id === transportId);

                    if (!transport) {
                        callback({ error: 'Transport not found' });
                        return;
                    }

                    const producer = await transport.produce({ kind, rtpParameters, appData });
                    logger.info(`Producer created [id:${producer.id}, kind:${kind}]`);

                    if (peer) {
                        peer.producers.push(producer);
                    }

                    producer.on('transportclose', () => {
                        logger.debug(`Producer transport closed [id:${producer.id}]`);
                        producer.close();
                    });

                    // Start recording/transcoding for video
                    if (kind === 'video') {
                        startRecord(producer).catch((err) => {
                            logger.error('Failed to start recording:', err);
                        });
                    }

                    // Broadcast new producer to others
                    socket.broadcast.emit('newProducer', { producerId: producer.id, kind });

                    callback({ id: producer.id });
                } catch (error) {
                    logger.error('Error producing:', error);
                    callback({ error: 'Failed to produce' });
                }
            });

            socket.on('transport-consume', async ({ transportId, producerId, rtpCapabilities }, callback) => {
                try {
                    const peer = peers.get(socket.id);
                    const transport = peer?.transports.find((t) => t.id === transportId);

                    if (!transport) {
                        callback({ error: 'Transport not found' });
                        return;
                    }

                    if (!router.canConsume({ producerId, rtpCapabilities })) {
                        callback({ error: 'Cannot consume' });
                        return;
                    }

                    const consumer = await transport.consume({
                        producerId,
                        rtpCapabilities,
                        paused: true,
                    });

                    logger.debug(`Consumer created [id:${consumer.id}, kind:${consumer.kind}]`);

                    if (peer) {
                        peer.consumers.push(consumer);
                    }

                    consumer.on('transportclose', () => {
                        logger.debug(`Consumer transport closed [id:${consumer.id}]`);
                        consumer.close();
                    });

                    consumer.on('producerclose', () => {
                        logger.debug(`Consumer producer closed [id:${consumer.id}]`);
                        socket.emit('producerClosed', { producerId });
                        consumer.close();
                    });

                    callback({
                        params: {
                            id: consumer.id,
                            producerId,
                            kind: consumer.kind,
                            rtpParameters: consumer.rtpParameters,
                        }
                    });
                } catch (error) {
                    logger.error('Error consuming:', error);
                    callback({ error: 'Failed to consume' });
                }
            });

            socket.on('consumer-resume', async ({ consumerId }) => {
                try {
                    const peer = peers.get(socket.id);
                    const consumer = peer?.consumers.find((c) => c.id === consumerId);

                    if (consumer) {
                        await consumer.resume();
                        logger.debug(`Consumer resumed [id:${consumerId}]`);
                    }
                } catch (error) {
                    logger.error('Error resuming consumer:', error);
                }
            });

            socket.on('getProducers', (callback) => {
                const producersList: Array<{ id: string; kind: string }> = [];

                for (const [peerId, peer] of peers.entries()) {
                    if (peerId !== socket.id) {
                        peer.producers.forEach((p) => {
                            producersList.push({ id: p.id, kind: p.kind });
                        });
                    }
                }

                callback(producersList);
            });
        });

        expressApp.all('*', (req, res) => {
            return handle(req, res);
        });

        server.listen(port, () => {
            logger.info(`🚀 Server ready on http://localhost:${port}`);
            logger.info(`📺 Stream page: http://localhost:${port}/stream`);
            logger.info(`👀 Watch page: http://localhost:${port}/watch`);
        });
    } catch (e) {
        logger.error('Failed to start server:', e);
        process.exit(1);
    }
})();
