import mongoose from "mongoose";

let connectionPromise = null;

export async function connectDatabase(uri) {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  if (!connectionPromise) {
    connectionPromise = mongoose.connect(uri).finally(() => {
      connectionPromise = null;
    });
  }

  await connectionPromise;
  return mongoose.connection;
}
