"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const nestjs_seeder_1 = require("nestjs-seeder");
const typeorm_1 = require("@nestjs/typeorm");
const database_config_1 = __importDefault(require("./config/database.config"));
const users_seeder_1 = require("./database/seeders/users.seeder");
const user_entity_1 = require("./modules/users/entities/user.entity");
(0, nestjs_seeder_1.seeder)({
    imports: [
        typeorm_1.TypeOrmModule.forRoot(database_config_1.default),
        typeorm_1.TypeOrmModule.forFeature([user_entity_1.User]),
    ],
}).run([users_seeder_1.UsersSeeder]);
