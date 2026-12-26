// 最小自建信令服务器：同时托管静态页 + PeerServer 信令。
// 本地运行：npm install && npm start  → http://localhost:3000（localhost 可用相机）
// 线上部署到带 HTTPS 的平台（Render / Railway / Fly.io / 自己的云服务器+域名+证书）后，
// 两台手机打开 https://你的域名/ 即可；页面会自动同源使用 /peerjs 信令需配合下方说明，
// 或在网址后加 ?peerHost=你的域名&peerPort=443&peerPath=/peerjs&peerSecure=1
const express = require('express');
const { ExpressPeerServer } = require('peer');
const path = require('path');

const app = express();
const port = process.env.PORT || 3000;
app.use(express.static(__dirname));
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));

const server = app.listen(port, () => console.log('remote-camera listening on', port));
const peerServer = ExpressPeerServer(server, { path: '/', allow_discovery: false });
app.use('/peerjs', peerServer);
