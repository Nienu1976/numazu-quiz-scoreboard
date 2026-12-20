import type { Env } from '../../../lib/types';
import { slashRequest } from '../../../lib/slash';
// 担当端末 → 中継: スラッシュ（POST）／ 操作画面が読む（GET ?after=ID）。キーは X-Slash-Key ヘッダ
export const onRequest: PagesFunction<Env> = ({ request, env }) => slashRequest(request, env, 'events');
