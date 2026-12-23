// Author: Minakus
// The smallest DevTools protocol client that does the job, on Node's built-in WebSocket.

export async function connect(url, deadline = 30000) {
  const socket = new WebSocket(url);
  let timer;
  await new Promise((done, fail) => {
    const give = () => fail(new Error('cannot connect to the browser'));
    timer = setTimeout(() => { socket.close(); give(); }, deadline);
    socket.onopen = done;
    socket.onerror = give;
    socket.onclose = give;
  }).finally(() => clearTimeout(timer));
  let nextId = 0;
  const pending = new Map();
  const listeners = new Set();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    const call = pending.get(message.id);
    if (!call) {
      for (const listener of listeners) listener(message);
      return;
    }
    pending.delete(message.id);
    clearTimeout(call.timer);
    if (message.error) call.fail(new Error(`${call.method}: ${message.error.message}`));
    else call.done(message.result);
  };
  socket.onclose = () => {
    for (const call of pending.values()) {
      clearTimeout(call.timer);
      call.fail(new Error('the browser closed the connection'));
    }
    pending.clear();
  };
  return {
    listeners,
    send(method, params = {}, sessionId, timeout = 60000) {
      return new Promise((done, fail) => {
        if (socket.readyState !== WebSocket.OPEN) {
          fail(new Error('the browser closed the connection'));
          return;
        }
        const id = ++nextId;
        const timer = setTimeout(() => {
          pending.delete(id);
          fail(new Error(`${method}: no answer after ${timeout} ms`));
        }, timeout);
        pending.set(id, { method, done, fail, timer });
        socket.send(JSON.stringify({ id, method, params, sessionId }));
      });
    },
  };
}
