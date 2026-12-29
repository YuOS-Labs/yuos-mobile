// Stands in for React Native's XMLHttpRequest, which `services/chat.ts` reads event streams with.
// Nothing goes over a network: a test looks at `streams` and sends events with `emit()`.
/** Every request the app sent and did not abort, in order. */
export const streams = [];

export class XMLHttpRequest {
  status = 0;
  responseText = '';
  headers = {};
  open(method, url) { Object.assign(this, { method, url }); }
  setRequestHeader(name, value) { this.headers[name] = value; }
  send(body) { this.body = body; streams.push(this); }
  abort() { if (streams.includes(this)) streams.splice(streams.indexOf(this), 1); }
  /** The computer sends these events. */
  emit(...events) {
    this.status = 200;
    this.responseText += events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join('');
    this.onprogress?.();
  }
}
