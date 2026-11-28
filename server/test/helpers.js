// Shared test harness: a real throwaway MongoDB (never Atlas) plus the app on a random port.
import http from 'node:http';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app.js';
import { connectDb, disconnectDb } from '../src/db.js';
import { attachRealtime, closeRealtime } from '../src/realtime.js';
import '../src/models/index.js';

export async function startTestServer() {
  const mongo = await MongoMemoryServer.create();
  await connectDb(mongo.getUri('lumen-test'));
  const server = http.createServer(createApp());
  attachRealtime(server);
  server.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  // api('POST', '/api/auth/login', { body, token }) -> { status, body, headers }
  const api = async (method, path, { body, token, headers = {} } = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: {
        ...(body !== undefined && { 'content-type': 'application/json' }),
        ...(token && { authorization: `Bearer ${token}` }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
  };

  const stop = async () => {
    // Closing Socket.IO also closes the HTTP server it is attached to.
    await closeRealtime();
    await disconnectDb();
    await mongo.stop();
  };

  return { base, api, stop };
}
