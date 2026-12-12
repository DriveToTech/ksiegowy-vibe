import { webOrigin } from './lib/api-base';

// Runs once when the Next server starts. In production a missing or
// unparsable APP_URL would make logout and session refresh send a wrong Origin
// to the API and silently break, so the server exits instead. Next only logs
// an error thrown from register() and keeps serving, hence process.exit.
export function register(): void {
  try {
    webOrigin();
  } catch (error) {
    console.error(`Web server configuration error: ${(error as Error).message}`);
    process.exit(1);
  }
}
