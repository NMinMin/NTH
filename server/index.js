import 'dotenv/config';
import {createApp} from './app.js';

const app = await createApp();
const server=app.listen(process.env.PORT||3000,()=>console.log('NTH Video ready'));
server.requestTimeout=0;
server.headersTimeout=60000;

