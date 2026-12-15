"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ChallengesModule = void 0;
const learner_challenges_controller_1 = require("./learner-challenges.controller");
const learner_challenges_service_1 = require("./learner-challenges.service");
const instructor_submissions_controller_1 = require("./instructor-submissions.controller");
const instructor_submissions_service_1 = require("./instructor-submissions.service");
const common_1 = require("@nestjs/common");
const designs_module_1 = require("../designs/designs.module");
const simulation_module_1 = require("../simulation/simulation.module");
const challenges_service_1 = require("./challenges.service");
const challenges_controller_1 = require("./challenges.controller");
let ChallengesModule = class ChallengesModule {
};
exports.ChallengesModule = ChallengesModule;
exports.ChallengesModule = ChallengesModule = __decorate([
    (0, common_1.Module)({
        imports: [designs_module_1.DesignsModule, simulation_module_1.SimulationModule],
        controllers: [challenges_controller_1.InstructorChallengesController, instructor_submissions_controller_1.InstructorSubmissionsController, learner_challenges_controller_1.LearnerChallengesController],
        providers: [challenges_service_1.ChallengesService, instructor_submissions_service_1.InstructorSubmissionsService, learner_challenges_service_1.LearnerChallengesService],
    })
], ChallengesModule);
