// Quick test script to verify FFMPEG paths work correctly
import * as path from 'path';

const HLS_PATH = path.join(process.cwd(), 'public', 'hls');

const hlsOutputPath = path.join(HLS_PATH, 'stream.m3u8');
const segmentPath = path.join(HLS_PATH, 'segment_%03d.ts');

console.log('Original paths:');
console.log('- HLS output:', hlsOutputPath);
console.log('- Segment:', segmentPath);

console.log('\nWith forward slashes:');
console.log('- HLS output:', hlsOutputPath.replace(/\\/g, '/'));
console.log('- Segment:', segmentPath.replace(/\\/g, '/'));

console.log('\nWith path.normalize:');
console.log('- HLS output:', path.normalize(hlsOutputPath));
console.log('- Segment:', path.normalize(segmentPath));
