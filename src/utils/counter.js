import { Counter } from "../models/Counter.js";

export async function nextCounter(key, session) {
  const counter = await Counter.findOneAndUpdate(
    { key },
    { $inc: { seq: 1 } },
    { new: true, upsert: true, ...(session ? { session } : {}) }
  );
  return counter.seq;
}
