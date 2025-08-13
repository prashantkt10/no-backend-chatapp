// Minimal P2P chat over WebRTC with manual copy/paste signaling
// No backend required

const elements = {
    status: document.getElementById('connectionStatus'),
    // simplified setup
    btnCreateOffer: document.getElementById('btnCreateOffer'),
    btnGenerateAnswer: document.getElementById('btnGenerateAnswer'),
    btnApplyRemote: document.getElementById('btnApplyRemote'),
    btnCopyLocal: document.getElementById('btnCopyLocal'),
    btnReset: document.getElementById('btnReset'),
    localSDP: document.getElementById('localSDP'),
    remoteSDP: document.getElementById('remoteSDP'),
    // chat
    chatLog: document.getElementById('chatLog'),
    messageForm: document.getElementById('messageForm'),
    messageInput: document.getElementById('messageInput'),
    btnSend: document.getElementById('btnSend'),
};

// WebRTC state
let rtcPeerConnection = null;
let dataChannel = null;
let role = null; // 'offerer' | 'answerer'

const iceServers = [
    // Public STUN servers to assist with NAT traversal. No TURN here to keep it backend-free.
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:global.stun.twilio.com:3478' },
];

function setStatus(text, kind = 'neutral') {
    elements.status.textContent = text;
    const el = elements.status;
    el.style.color = kind === 'error' ? 'var(--danger)' : kind === 'ok' ? 'var(--accent-2)' : 'var(--muted)';
}

function appendBubble(text, who = 'meta') {
    const div = document.createElement('div');
    div.className = `bubble ${who}`;
    div.textContent = text;
    elements.chatLog.appendChild(div);
    elements.chatLog.scrollTop = elements.chatLog.scrollHeight;
}

function enableChat(enabled) {
    elements.messageInput.disabled = !enabled;
    elements.btnSend.disabled = !enabled;
}

function toBase64(data) {
    return btoa(unescape(encodeURIComponent(JSON.stringify(data))));
}

function fromBase64(text) {
    try {
        return JSON.parse(decodeURIComponent(escape(atob(text))));
    } catch (e) {
        return null;
    }
}

function createPeerConnection() {
    if (rtcPeerConnection) {
        try { rtcPeerConnection.close(); } catch (_) { }
    }
    rtcPeerConnection = new RTCPeerConnection({ iceServers });

    rtcPeerConnection.onicecandidate = (event) => {
        if (!event.candidate && rtcPeerConnection.localDescription) {
            elements.localSDP.value = toBase64(rtcPeerConnection.localDescription);
        }
    };

    rtcPeerConnection.onconnectionstatechange = () => {
        const state = rtcPeerConnection.connectionState;
        if (state === 'connected') {
            setStatus('Connected', 'ok');
            appendBubble('Connected', 'meta');
            enableChat(true);
        } else if (state === 'disconnected' || state === 'failed' || state === 'closed') {
            setStatus('Disconnected', 'error');
            appendBubble('Disconnected', 'meta');
            enableChat(false);
        } else if (state === 'connecting') {
            setStatus('Connecting...');
        }
    };

    rtcPeerConnection.ondatachannel = (event) => {
        // Peer side receives channel from host
        dataChannel = event.channel;
        wireDataChannel(dataChannel);
    };

    return rtcPeerConnection;
}

function wireDataChannel(channel) {
    channel.onopen = () => {
        setStatus('Connected', 'ok');
        appendBubble('Data channel open', 'meta');
        enableChat(true);
    };
    channel.onclose = () => {
        setStatus('Disconnected', 'error');
        appendBubble('Data channel closed', 'meta');
        enableChat(false);
    };
    channel.onerror = (e) => {
        console.error('DataChannel error', e);
    };
    channel.onmessage = (event) => {
        appendBubble(String(event.data), 'them');
    };
}

function resetAll() {
    try { dataChannel && dataChannel.close(); } catch (_) { }
    try { rtcPeerConnection && rtcPeerConnection.close(); } catch (_) { }
    dataChannel = null;
    rtcPeerConnection = null;
    role = null;
    elements.localSDP.value = '';
    elements.remoteSDP.value = '';
    enableChat(false);
    setStatus('Disconnected');
}

async function createOffer() {
    resetAll();
    role = 'offerer';
    const pc = createPeerConnection();

    dataChannel = pc.createDataChannel('chat', { ordered: true });
    wireDataChannel(dataChannel);

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    // The final Base64 string will be filled when ICE gathering completes
    setStatus('Offer created. Send to peer.');
    appendBubble('Offer created. Copy and send it to your peer.', 'meta');
}

async function applyRemote() {
    const text = elements.remoteSDP.value.trim();
    const sdp = fromBase64(text);
    if (!sdp) {
        alert('Invalid remote description. Ensure you pasted the full text.');
        return;
    }
    if (!rtcPeerConnection) {
        // If no PC yet and the remote is an offer, user likely meant to answer. Guide them.
        if (sdp.type === 'offer') {
            appendBubble('Remote is an offer. Click "Generate Answer" instead.', 'meta');
            return;
        }
        appendBubble('Create an offer first, then apply the remote answer.', 'meta');
        return;
    }
    await rtcPeerConnection.setRemoteDescription(new RTCSessionDescription(sdp));
    setStatus('Remote applied. Connecting...');
}

async function generateAnswer() {
    const offerText = elements.remoteSDP.value.trim();
    if (!offerText) {
        alert('Paste a valid remote offer first.');
        return;
    }
    resetAll();
    role = 'answerer';
    const pc = createPeerConnection();

    const sdp = fromBase64(offerText);
    if (!sdp || sdp.type !== 'offer') {
        alert('Paste a valid remote offer first.');
        return;
    }
    await pc.setRemoteDescription(new RTCSessionDescription(sdp));

    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    setStatus('Answer created. Send it back to the offerer.');
    appendBubble('Answer created. Copy and send it to the other side.', 'meta');
}

function sendMessage(text) {
    if (!dataChannel || dataChannel.readyState !== 'open') return;
    dataChannel.send(text);
    appendBubble(text, 'me');
}

// Events
elements.btnCreateOffer.addEventListener('click', createOffer);
elements.btnGenerateAnswer.addEventListener('click', generateAnswer);
elements.btnApplyRemote.addEventListener('click', applyRemote);
elements.btnCopyLocal.addEventListener('click', () => {
    if (!elements.localSDP.value) return;
    navigator.clipboard.writeText(elements.localSDP.value).catch(() => { });
});
elements.btnReset.addEventListener('click', resetAll);

elements.messageForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = elements.messageInput.value.trim();
    if (!text) return;
    elements.messageInput.value = '';
    sendMessage(text);
});

// Initial state
enableChat(false);
setStatus('Disconnected');


