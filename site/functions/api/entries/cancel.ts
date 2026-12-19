import type { Env } from '../../../lib/types';
import { cancelEntry } from '../../../lib/handlers';
export const onRequestPost: PagesFunction<Env> = ({ request, env, waitUntil }) => cancelEntry(request, env, new Date(), waitUntil);
