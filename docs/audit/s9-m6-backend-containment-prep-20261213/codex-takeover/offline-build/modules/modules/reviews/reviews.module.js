"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ReviewsModule = void 0;
const common_1 = require("@nestjs/common");
const designs_module_1 = require("../designs/designs.module");
const roles_module_1 = require("../roles/roles.module");
const review_comments_service_1 = require("./review-comments.service");
const review_grants_service_1 = require("./review-grants.service");
const reviews_controller_1 = require("./reviews.controller");
let ReviewsModule = class ReviewsModule {
};
exports.ReviewsModule = ReviewsModule;
exports.ReviewsModule = ReviewsModule = __decorate([
    (0, common_1.Module)({
        imports: [designs_module_1.DesignsModule, roles_module_1.RolesModule],
        controllers: [reviews_controller_1.DesignReviewsController, reviews_controller_1.ReviewsController],
        providers: [review_grants_service_1.ReviewGrantsService, review_comments_service_1.ReviewCommentsService],
    })
], ReviewsModule);
