import type { Env } from '../../../lib/types';
import { adminList, adminDeleteAll } from '../../../lib/handlers';
export const onRequestGet: PagesFunction<Env> = ({ env }) => adminList(env);
// 大会後の全件削除（body: {"confirm":"DELETE_ALL"}）
export const onRequestDelete: PagesFunction<Env> = ({ request, env, waitUntil }) => adminDeleteAll(env, request, waitUntil);
