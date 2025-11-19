// Shared types for server and client
export interface PeerState {
    socketId: string;
    transports: Map<string, any>;
    producers: Map<string, any>;
    consumers: Map<string, any>;
}

export interface RTCTransportParams {
    id: string;
    iceParameters: any;
    iceCandidates: any[];
    dtlsParameters: any;
}

export interface ProduceParams {
    transportId: string;
    kind: 'audio' | 'video';
    rtpParameters: any;
    appData?: any;
}

export interface ConsumeParams {
    transportId: string;
    producerId: string;
    rtpCapabilities: any;
}

export interface FFMPEGRecording {
    producerId: string;
    process: any;
    transport: any;
    isActive: boolean;
}
