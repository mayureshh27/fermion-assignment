import * as mediasoup from 'mediasoup';
import * as fs from 'fs';
import * as path from 'path';

/**
 * Generates an SDP file for FFMPEG to consume RTP streams from mediasoup
 */
export function generateSDPFile(
    producerTransport: mediasoup.types.PlainTransport,
    producer: mediasoup.types.Producer,
    outputPath: string
): void {
    const { rtpParameters } = producer;
    const codec = rtpParameters.codecs[0];

    // Basic SDP structure for VP8 video
    const sdp = [
        'v=0',
        'o=- 0 0 IN IP4 127.0.0.1',
        's=Mediasoup Stream',
        'c=IN IP4 127.0.0.1',
        't=0 0',
        `m=video ${producerTransport.tuple.localPort} RTP/AVP ${codec.payloadType}`,
        `a=rtpmap:${codec.payloadType} ${codec.mimeType.split('/')[1]}/${codec.clockRate}`,
        'a=recvonly',
    ].join('\n');

    fs.writeFileSync(outputPath, sdp);
}

/**
 * Ensure HLS output directory exists
 */
export function ensureHLSDirectory(hlsPath: string): void {
    if (!fs.existsSync(hlsPath)) {
        fs.mkdirSync(hlsPath, { recursive: true });
    }
}

/**
 * Clear old HLS segments
 */
export function clearHLSDirectory(hlsPath: string): void {
    if (fs.existsSync(hlsPath)) {
        const files = fs.readdirSync(hlsPath);
        files.forEach(file => {
            const filePath = path.join(hlsPath, file);
            if (fs.statSync(filePath).isFile()) {
                fs.unlinkSync(filePath);
            }
        });
    }
}
