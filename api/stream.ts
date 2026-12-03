import { handleStreamRequest } from './_lib/cinevaApi';

export default async function handler(req: any, res: any) {
  await handleStreamRequest(req, res);
}
