import { ZodError } from "zod";
import { ApiError } from "../utils/ApiError.js";

export function validate(schema) {
  return (req, res, next) => {
    try {
      const result = schema.parse({
        body: req.body,
        params: req.params,
        query: req.query
      });
      req.body = result.body ?? req.body;
      req.validated = {
        params: result.params ?? req.params,
        query: result.query ?? req.query
      };
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        const fields = {};
        for (const issue of error.issues) {
          fields[issue.path.slice(1).join(".") || "request"] = issue.message;
        }
        throw new ApiError(400, "Validation failed", fields);
      }
      throw error;
    }
  };
}
