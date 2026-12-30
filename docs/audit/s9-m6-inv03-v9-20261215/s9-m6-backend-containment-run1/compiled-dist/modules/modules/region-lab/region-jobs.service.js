"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.RegionJobs = void 0;
const common_1 = require("@nestjs/common");
const node_crypto_1 = require("node:crypto");
const region_store_service_1 = require("./region-store.service");
const region_executor_1 = require("./worker/region-executor");
const region_policy_1 = require("./region-policy");
let RegionJobs = class RegionJobs {
    store;
    executor;
    logger = new common_1.Logger("RegionLabJobs");
    instance = (0, node_crypto_1.randomUUID)();
    timer;
    closed = false;
    ticking = false;
    backoff = 0;
    active;
    constructor(store, executor) {
        this.store = store;
        this.executor = executor;
    }
    onApplicationBootstrap() {
        if (process.env.REGION_LAB_DISPATCH_ENABLED === "false") {
            this.logger.log("Region Lab in-process dispatch disabled (REGION_LAB_DISPATCH_ENABLED=false); dedicated OS-contained region-worker handles compute jobs");
            return;
        }
        this.timer = setInterval(() => {
            void this.tick();
        }, region_policy_1.REGION_POLICY.pollMs);
        this.timer.unref();
        void this.tick();
    }
    async tick() {
        if (this.closed ||
            this.ticking ||
            this.executor.isQuarantined?.() ||
            Date.now() < this.backoff)
            return;
        this.ticking = true;
        try {
            if (this.active) {
                if (!(await this.store.canContinue(this.active.id, this.active.token)))
                    this.active.controller.abort();
                return;
            }
            const row = await this.store.claim(this.instance);
            if (!row)
                return;
            const controller = new AbortController();
            const done = this.executor
                .run(row.id, row.lease_token, row.snapshot, controller.signal)
                .then((result) => this.store.finish(row.id, row.lease_token, { result }), (error) => {
                if (this.executor.isQuarantined?.())
                    throw error;
                return this.store.finish(row.id, row.lease_token, error instanceof region_executor_1.RegionExecutionError &&
                    error.code === "CANCELLED" &&
                    !this.closed
                    ? { cancelled: true }
                    : {
                        failure: {
                            code: error instanceof region_executor_1.RegionExecutionError &&
                                error.code !== "CANCELLED"
                                ? error.code
                                : "WORKER_INTERRUPTED",
                            message: "Isolated execution did not complete; submit a new request to retry",
                        },
                    });
            })
                .then(() => undefined)
                .catch(() => {
                this.logger.warn("Result was not published; durable lease recovery will fence this run");
            })
                .finally(() => {
                this.active = undefined;
            });
            this.active = { id: row.id, token: row.lease_token, controller, done };
        }
        catch {
            this.backoff = Date.now() + 5000;
            this.logger.warn("Region Lab dispatch deferred; database and migration must be available");
        }
        finally {
            this.ticking = false;
        }
    }
    async onModuleDestroy() {
        this.closed = true;
        clearInterval(this.timer);
        this.active?.controller.abort();
        await this.active?.done;
    }
};
exports.RegionJobs = RegionJobs;
exports.RegionJobs = RegionJobs = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [region_store_service_1.RegionStore,
        region_executor_1.RegionExecutor])
], RegionJobs);
