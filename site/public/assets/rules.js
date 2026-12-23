import { api, fillConfig } from './common.js';
const r = await api('/api/config');
if (r.ok) fillConfig(r.data);
