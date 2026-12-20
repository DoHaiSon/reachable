/**
 * Fakes for the engine tests: fetch, WebSocket and RTCPeerConnection driven by
 * (fake) timers, so tests control when each probe answers.
 */

/**
 * Fake fetch that answers each call after a set delay.
 *
 * Parameters
 * ----------
 * plan
 *     List of steps, one per call, or a function (url, index) returning a
 *     step. A step is {delay, ok, body, status}: ok true resolves, false
 *     rejects with TypeError, delay Infinity never answers. body makes the
 *     response readable as JSON, status sets response.ok.
 *
 * Returns
 * -------
 * The fake fetch function, with a calls list of {url, init, at} where at is
 * Date.now() at the call.
 */
export function fakeFetch(plan) {
  const calls = [];
  const impl = (url, init = {}) => {
    const index = calls.length;
    const step = typeof plan === "function" ? plan(url, index) : plan[Math.min(index, plan.length - 1)];
    calls.push({ url, init, at: Date.now() });
    return new Promise((resolve, reject) => {
      let timer = null;
      if (Number.isFinite(step.delay)) {
        timer = setTimeout(() => {
          if (!step.ok) {
            reject(new TypeError("Failed to fetch"));
            return;
          }
          const status = step.status || 200;
          resolve({
            type: init.mode === "no-cors" ? "opaque" : "cors",
            ok: status >= 200 && status < 300,
            status,
            json: async () => {
              if (typeof step.body === "string") return JSON.parse(step.body);
              return step.body;
            },
          });
        }, step.delay);
      }
      if (init.signal) {
        init.signal.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(new DOMException("aborted", "AbortError"));
        }, { once: true });
      }
    });
  };
  impl.calls = calls;
  return impl;
}

/**
 * Fake WebSocket class.
 *
 * Parameters
 * ----------
 * plan
 *     Step for every socket: {delay, ok, throws}. ok true fires onopen, false
 *     fires onerror then onclose, delay Infinity fires nothing, throws makes
 *     the constructor throw.
 *
 * Returns
 * -------
 * A class with a static list of created sockets.
 */
export function fakeWebSocket(plan) {
  return class FakeSocket {
    static sockets = [];

    constructor(url, subprotocol) {
      if (plan.throws) throw new SyntaxError("bad url");
      this.url = url;
      this.subprotocol = subprotocol;
      this.argCount = arguments.length;
      this.closed = false;
      FakeSocket.sockets.push(this);
      if (Number.isFinite(plan.delay)) {
        setTimeout(() => {
          if (this.closed) return;
          if (plan.ok) this.onopen && this.onopen({});
          else {
            this.onerror && this.onerror({});
            this.onclose && this.onclose({});
          }
        }, plan.delay);
      }
    }

    close() {
      this.closed = true;
    }
  };
}

/**
 * Fake RTCPeerConnection class.
 *
 * Parameters
 * ----------
 * behaviour
 *     Map from STUN address to a step: {srflxAt} fires a host candidate then
 *     a srflx candidate at that time, {completeAt} ends gathering with no
 *     srflx, {} never answers.
 *
 * Returns
 * -------
 * A class with a static list of created connections.
 */
export function fakePeerConnection(behaviour) {
  return class FakePeer {
    static peers = [];

    constructor(config) {
      this.server = config.iceServers[0].urls;
      this.iceGatheringState = "new";
      this.closed = false;
      FakePeer.peers.push(this);
    }

    createDataChannel() {
      return {};
    }

    async createOffer() {
      return { type: "offer", sdp: "" };
    }

    async setLocalDescription() {
      const step = behaviour[this.server] || {};
      this.iceGatheringState = "gathering";
      setTimeout(() => this.emit({ candidate: "candidate:1 1 udp 2122260223 10.0.0.2 5000 typ host" }), 1);
      if (Number.isFinite(step.srflxAt)) {
        setTimeout(() => this.emit({ candidate: "candidate:2 1 udp 1686052607 203.0.113.9 5000 typ srflx raddr 10.0.0.2 rport 5000" }), step.srflxAt);
      }
      if (Number.isFinite(step.completeAt)) {
        setTimeout(() => {
          if (this.closed) return;
          this.iceGatheringState = "complete";
          this.onicegatheringstatechange && this.onicegatheringstatechange();
        }, step.completeAt);
      }
    }

    emit(candidate) {
      if (!this.closed && this.onicecandidate) this.onicecandidate({ candidate });
    }

    close() {
      this.closed = true;
    }
  };
}
