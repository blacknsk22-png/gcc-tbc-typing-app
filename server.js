import os from 'node:os';
import { createApp } from './src/app.js';

const PORT = Number(process.env.PORT || 3005);
const HOST = process.env.HOST || '0.0.0.0';

const { server } = createApp();

server.listen(PORT, HOST, () => {
  console.log(`\nGCC-TBC Typing Practice Portal (By SURAJ PRAJAPATI) running at http://localhost:${PORT}`);
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        console.log(`LAN Access (${name}): http://${net.address}:${PORT}`);
      }
    }
  }
  console.log(`Admin Portal: http://localhost:${PORT}/admin`);
  console.log('Default Admin Login: admin / admin123\n');
});
