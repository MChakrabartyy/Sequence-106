// Stand-ins for the exchanges, which speak in the format of each one's documentation.
import type { Page, WebSocketRoute } from '@playwright/test';

const time = () => new Date().toISOString().replace('Z', '000Z');

export async function coinbase(page: Page) {
  const seen = { connections: 0, snapshots: 0 };
  await page.routeWebSocket('wss://advanced-trade-ws.coinbase.com/', (socket) => {
    seen.connections += 1;
    let number = 0;
    let timer: ReturnType<typeof setInterval> | undefined;
    const send = (type: string, product: string, updates: string[][]) =>
      socket.send(JSON.stringify({
        channel: 'l2_data', client_id: '', timestamp: time(), sequence_num: number++,
        events: [{ type, product_id: product, updates: updates.map(([side, price_level, new_quantity]) => ({ side, event_time: time(), price_level, new_quantity })) }],
      }));
    socket.onMessage((raw) => {
      const { type, channel, product_ids: [product] = [] } = JSON.parse(String(raw));
      if (channel !== 'level2') return;
      clearInterval(timer);
      if (type === 'unsubscribe') return;
      seen.snapshots += 1;
      send('snapshot', product, [['bid', '100.00', '5'], ['bid', '99.99', '3'], ['offer', '100.02', '4'], ['offer', '100.03', '9']]);
      timer = setInterval(() => send('update', product, [['bid', '99.99', String((number % 7) + 1)]]), 40);
    });
    socket.onClose(() => clearInterval(timer));
  });
  return seen;
}

export async function binance(page: Page) {
  let last = 1000;
  let socket: WebSocketRoute | null = null;
  await page.routeWebSocket(/data-stream\.binance\.vision/, (route) => {
    socket = route;
    const timer = setInterval(() => {
      const first = last + 1;
      last += 3;
      socket!.send(JSON.stringify({ e: 'depthUpdate', E: Date.now(), s: 'BTCUSDT', U: first, u: last, b: [['100.00', String(last % 9 + 1)]], a: [] }));
    }, 50);
    route.onClose(() => clearInterval(timer));
  });
  await page.route(/data-api\.binance\.vision/, (route) =>
    route.fulfill({ json: { lastUpdateId: last, bids: [['100.00', '2'], ['99.90', '4']], asks: [['100.10', '3']] }, headers: { 'access-control-allow-origin': '*' } }));
}
