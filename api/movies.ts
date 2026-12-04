import { handleMoviesApiRequest } from './_lib/cinevaApi';

export default async function handler(req: any, res: any) {
  await handleMoviesApiRequest(req, res);
}
