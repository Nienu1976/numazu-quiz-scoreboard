import type { Env } from '../../../lib/types';
import { slashRequest } from '../../../lib/slash';
// 得点表示 → 中継: いまの問題番号（POST）／ 担当端末が読む（GET）。キーは X-Slash-Key ヘッダ
export const onRequest: PagesFunction<Env> = ({ request, env }) => slashRequest(request, env, 'state');
