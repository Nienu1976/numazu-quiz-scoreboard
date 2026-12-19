import type { Env } from '../../../../lib/types';
import { adminPatch, adminCancel } from '../../../../lib/handlers';
export const onRequestPatch: PagesFunction<Env, 'id'> = ({ request, env, params, waitUntil }) => adminPatch(env, String(params.id), request, new Date(), waitUntil);
export const onRequestDelete: PagesFunction<Env, 'id'> = ({ env, params, waitUntil }) => adminCancel(env, String(params.id), new Date(), waitUntil);
