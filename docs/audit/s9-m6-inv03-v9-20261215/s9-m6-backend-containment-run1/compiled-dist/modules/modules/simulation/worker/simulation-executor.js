"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SimulationExecutor = exports.EXECUTION_BOUNDS = void 0;
const zod_1 = require("zod");
const fingerprint_1 = require("../../../common/contracts/phase2/fingerprint");
const node_crypto_1 = require("node:crypto");
const compute_1 = require("../engine/compute");
const worker_factory_1 = require("./worker-factory");
const executor_error_1 = require("./executor-error");
exports.EXECUTION_BOUNDS = Object.freeze({
    queue: 4,
    durableMs: 5000,
    previewMs: 2000,
    previewEntries: 128,
    previewTtlMs: 30000,
});
class SimulationExecutor {
    factory;
    slots = new Map();
    latestPreview = new Map();
    queue = [];
    active;
    worker;
    retiring;
    closed = false;
    lastDiagnostics;
    get diagnostics() {
        return this.lastDiagnostics ? { ...this.lastDiagnostics } : undefined;
    }
    constructor(factory = worker_factory_1.createComputeWorker) {
        this.factory = factory;
    }
    get state() {
        return {
            active: this.active ? 1 : 0,
            queued: this.queue.length,
            reservations: this.slots.size,
            previewEntries: this.latestPreview.size,
            closed: this.closed,
        };
    }
    reserve(owner, priority, admission = {}) {
        if (this.closed)
            throw new executor_error_1.ExecutionError("UNAVAILABLE");
        if (!owner || owner.length > 128)
            throw new TypeError("A bounded authenticated owner id is required");
        this.expirePreviewEntries();
        let editor;
        if (priority === "preview") {
            const session = admission.editorSessionId, sequence = admission.sequence;
            if (!session ||
                !zod_1.z.uuid().safeParse(session).success ||
                !Number.isSafeInteger(sequence) ||
                sequence < 0)
                throw new TypeError("Preview requires editor UUID and nonnegative integer sequence");
            editor = owner + ":" + session;
            const old = this.latestPreview.get(editor);
            if (old && sequence <= old.sequence)
                throw new executor_error_1.ExecutionError("CANCELLED");
            if (!old && this.latestPreview.size >= exports.EXECUTION_BOUNDS.previewEntries)
                throw new executor_error_1.ExecutionError("RATE_LIMITED");
            if (admission.signal?.aborted)
                throw new executor_error_1.ExecutionError("CANCELLED");
            if ([...this.slots.values()].some((s) => s.owner === owner && s.priority === "durable"))
                throw new executor_error_1.ExecutionError("RATE_LIMITED", "DURABLE_PENDING");
            for (const slot of [...this.slots.values()])
                if (slot.editor === editor)
                    this.cancel(slot, "CANCELLED");
        }
        else {
            if ([...this.slots.values()].some((s) => s.owner === owner && s.priority === "durable"))
                throw new executor_error_1.ExecutionError("RATE_LIMITED");
            if (this.active?.priority === "preview")
                this.cancel(this.active, "CANCELLED");
            while (this.slots.size >=
                (this.active ? exports.EXECUTION_BOUNDS.queue + 1 : exports.EXECUTION_BOUNDS.queue)) {
                const preview = this.queue.find((s) => s.priority === "preview");
                if (!preview)
                    break;
                this.cancel(preview, "CANCELLED");
            }
        }
        if (this.slots.size >=
            (this.active ? exports.EXECUTION_BOUNDS.queue + 1 : exports.EXECUTION_BOUNDS.queue))
            throw new executor_error_1.ExecutionError("RATE_LIMITED");
        const deadline = priority === "durable"
            ? exports.EXECUTION_BOUNDS.durableMs
            : exports.EXECUTION_BOUNDS.previewMs;
        const expiresAt = Date.now() + deadline;
        let resolve, reject;
        const result = new Promise((yes, no) => {
            resolve = yes;
            reject = no;
        });
        void result.catch(() => undefined);
        const slot = {
            id: (0, node_crypto_1.randomUUID)(),
            owner,
            priority,
            editor,
            resolve,
            reject,
            result,
            expiresAt,
            timer: setTimeout(() => this.cancel(slot, "TIMEOUT"), deadline),
        };
        this.slots.set(slot.id, slot);
        this.queue.push(slot);
        if (editor)
            this.latestPreview.set(editor, {
                sequence: admission.sequence,
                expiresAt: Date.now() + exports.EXECUTION_BOUNDS.previewTtlMs,
            });
        if (priority === "preview" && admission.signal) {
            const abort = () => this.cancel(slot, "CANCELLED");
            admission.signal.addEventListener("abort", abort, { once: true });
            slot.removeAbort = () => admission.signal.removeEventListener("abort", abort);
        }
        return {
            id: slot.id,
            expiresAt,
            result,
            start: (calculation) => {
                if (!this.slots.has(slot.id))
                    throw new executor_error_1.ExecutionError("TIMEOUT");
                if (Date.now() >= slot.expiresAt) {
                    this.cancel(slot, "TIMEOUT");
                    throw new executor_error_1.ExecutionError("TIMEOUT");
                }
                if (slot.calculation)
                    throw new TypeError("Reservation already started");
                try {
                    const parsed = compute_1.calculationSchema.parse(calculation);
                    if ((priority === "preview") !== (parsed.kind === "preview"))
                        throw new TypeError("Calculation priority differs from reservation");
                    slot.calculation = parsed;
                    this.pump();
                }
                catch (error) {
                    this.cancel(slot, "CANCELLED");
                    throw error;
                }
            },
            release: () => this.cancel(slot, "CANCELLED"),
        };
    }
    submit(owner, calculation, admission = {}) {
        const parsed = compute_1.calculationSchema.parse(calculation);
        const reservation = this.reserve(owner, parsed.kind === "preview" ? "preview" : "durable", admission);
        reservation.start(parsed);
        return reservation.result;
    }
    cancelReservation(id) {
        const slot = this.slots.get(id);
        if (slot)
            this.cancel(slot, "CANCELLED");
    }
    cancelOwner(owner) {
        for (const slot of [...this.slots.values()])
            if (slot.owner === owner)
                this.cancel(slot, "CANCELLED");
        for (const key of this.latestPreview.keys())
            if (key.startsWith(owner + ":"))
                this.latestPreview.delete(key);
    }
    async close() {
        this.closed = true;
        for (const slot of [...this.slots.values()])
            this.cancel(slot, "UNAVAILABLE");
        this.latestPreview.clear();
        await this.retire();
    }
    expirePreviewEntries() {
        const now = Date.now();
        for (const [key, value] of this.latestPreview)
            if (value.expiresAt <= now)
                this.latestPreview.delete(key);
    }
    finish(slot) {
        clearTimeout(slot.timer);
        slot.removeAbort?.();
        this.slots.delete(slot.id);
        this.queue = this.queue.filter((s) => s !== slot);
        if (this.active === slot)
            this.active = undefined;
    }
    cancel(slot, code) {
        if (!this.slots.has(slot.id))
            return;
        const running = this.active === slot;
        this.finish(slot);
        slot.reject(new executor_error_1.ExecutionError(code));
        if (running)
            void this.retire();
        else
            this.pump();
    }
    async retire() {
        if (this.retiring)
            return this.retiring;
        const worker = this.worker;
        this.worker = undefined;
        if (!worker) {
            this.pump();
            return;
        }
        this.retiring = worker
            .terminate()
            .catch(() => undefined)
            .finally(() => {
            this.retiring = undefined;
            this.pump();
        });
        return this.retiring;
    }
    pump() {
        if (this.closed || this.active || this.retiring)
            return;
        const ready = this.queue.filter((s) => s.calculation);
        const next = ready.find((s) => s.priority === "durable") ?? ready[0];
        if (!next)
            return;
        if (Date.now() >= next.expiresAt) {
            this.cancel(next, "TIMEOUT");
            return;
        }
        this.queue = this.queue.filter((s) => s !== next);
        this.active = next;
        try {
            if (!this.worker) {
                const worker = this.factory();
                this.worker = worker;
                worker.on("message", (message) => {
                    if (this.worker === worker)
                        this.message(message);
                });
                worker.on("error", () => {
                    if (this.worker === worker)
                        this.workerFailed();
                });
                worker.on("exit", () => {
                    if (this.worker === worker)
                        this.workerFailed();
                });
            }
            this.worker.postMessage({ id: next.id, calculation: next.calculation });
        }
        catch {
            this.workerFailed();
        }
    }
    message(value) {
        const slot = this.active;
        if (slot && Date.now() >= slot.expiresAt) {
            this.cancel(slot, "TIMEOUT");
            return;
        }
        if (!slot || !value || typeof value !== "object") {
            this.workerFailed();
            return;
        }
        const message = value;
        if (message.id !== slot.id) {
            this.workerFailed();
            return;
        }
        if (message.error) {
            const code = message.error.code;
            const safe = code === "COMPLEXITY_LIMIT" || code === "COMPUTE_FAILED"
                ? code
                : "WORKER_CRASH";
            this.finish(slot);
            slot.reject(new executor_error_1.ExecutionError(safe));
            this.pump();
            return;
        }
        const parsed = compute_1.computeResultSchema.safeParse(message.result);
        if (!parsed.success) {
            this.workerFailed();
            return;
        }
        const result = parsed.data, calculation = slot.calculation;
        const identityOk = result.fingerprint === (0, fingerprint_1.inputFingerprint)(calculation.snapshot);
        const shapeOk = result.validation.ok
            ? calculation.kind === "preview"
                ? result.preview !== null && result.output === null
                : result.output?.kind === calculation.kind && result.preview === null
            : result.output === null && result.preview === null;
        if (!identityOk || !shapeOk) {
            this.workerFailed();
            return;
        }
        const diagnostics = message.diagnostics;
        if (diagnostics &&
            typeof diagnostics.elapsedMs === "number" &&
            Number.isFinite(diagnostics.elapsedMs) &&
            typeof diagnostics.postCalculationHeapBytes === "number" &&
            Number.isFinite(diagnostics.postCalculationHeapBytes))
            this.lastDiagnostics = {
                elapsedMs: diagnostics.elapsedMs,
                postCalculationHeapBytes: diagnostics.postCalculationHeapBytes,
            };
        this.finish(slot);
        slot.resolve(parsed.data);
        this.pump();
    }
    workerFailed() {
        const slot = this.active;
        if (slot) {
            this.finish(slot);
            slot.reject(new executor_error_1.ExecutionError("WORKER_CRASH"));
        }
        void this.retire();
    }
}
exports.SimulationExecutor = SimulationExecutor;
