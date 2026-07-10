import { Router } from "express";
import { getJobStatus, getJobResult, startImport } from "../controllers/import.controller";

const router = Router();

router.post("/", startImport);
router.get("/:jobId/status", getJobStatus);
router.get("/:jobId/result", getJobResult);

export default router;
