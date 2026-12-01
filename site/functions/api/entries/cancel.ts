import type { Env } from '../../../lib/types';
import { cancelEntry } from '../../../lib/handlers';
export const onRequestPost: PagesFunction<Env> = ({ request, env }) => cancelEntry(request, env);
