"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SocialModule = void 0;
const common_1 = require("@nestjs/common");
const auth_module_1 = require("../auth/auth.module");
const users_module_1 = require("../users/users.module");
const account_module_1 = require("../account/account.module");
const social_controller_1 = require("./social.controller");
const social_store_1 = require("./social-store");
const provider_client_1 = require("./provider-client");
const social_flow_service_1 = require("./social-flow.service");
const social_account_service_1 = require("./social-account.service");
let SocialModule = class SocialModule {
};
exports.SocialModule = SocialModule;
exports.SocialModule = SocialModule = __decorate([
    (0, common_1.Module)({
        imports: [auth_module_1.AuthModule, users_module_1.UsersModule, account_module_1.AccountModule],
        controllers: [social_controller_1.SocialController],
        providers: [
            social_store_1.SocialStore,
            provider_client_1.ProviderClient,
            social_flow_service_1.SocialFlowService,
            social_account_service_1.SocialAccountService,
        ],
    })
], SocialModule);
