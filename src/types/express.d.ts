import 'express';

declare module 'express' {
  export interface Request {
    /** Authenticated Mongo ObjectId encoded as a 24-character hex string. */
    userId?: string;
  }
}
