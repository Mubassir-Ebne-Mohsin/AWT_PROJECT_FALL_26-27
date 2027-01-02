import { chatRequestSchema, chatReplySchema, chatStatusSchema } from "./ai-chat.schema";
import { investigationCreateSchema, investigationPlanRequestSchema, investigationExecuteSchema, investigationRecordSchema, investigationListSchema } from "./investigation-lifecycle.schema";
import { socialRegistrationSchema,socialPasswordProofSchema,socialProofRequestSchema,socialReauthRequestSchema,socialPasswordRequestSchema,socialDeleteRequestSchema } from "@/common/contracts/phase3/social.schema";
import { providerAvailabilitySchema,identitiesSchema,pendingSocialSchema,completionSchema,proofSchema,socialSessionSchema } from "@/common/contracts/phase3/social.schema";
import {
  publicChallengeListSchema,
  publicChallengeSchema,
  attemptSchema,
  attemptViewSchema,
  submitAttemptSchema,
  submissionSchema,
  challengeProgressSchema,
} from "@/common/contracts/phase3/attempts.schema";
import { createFeedbackRequestSchema, instructorSubmissionDetailSchema, instructorSubmissionListSchema } from "@/common/contracts/phase3/instructor-submissions.schema";
import { feedbackSchema } from "@/common/contracts/phase3/attempts.schema";
import { accountExportSchema, deleteAccountSchema, passwordChangeSchema, profileUpdateSchema } from "@/common/contracts/phase3/account.schema";
import { authSessionSchema } from "@/modules/auth/dto/auth.dto";
import { userResponseSchema } from "@/modules/users/dto/user.dto";
import { z } from "zod";
import {
  aiAcceptedSchema,
  aiEvidenceSchema,
  aiJobSchema,
  aiReadinessSchema,
  aiRequestSchema,
  aiResultSchema,
} from "@/common/contracts/phase3/ai.schema";
import { aiDescribePreparedSchema, aiDescribeRequestSchema, aiFixIntentRequestSchema, aiFixIntentSchema, aiTasksReadinessSchema, aiWhatIfRequestSchema, aiWhatIfSchema } from "@/common/contracts/phase3/ai-tasks.schema";
import { fixesRequestSchema, fixesSchema } from "@/common/contracts/phase3/fixes.schema";
import { ladderRequestSchema, ladderSchema } from "@/common/contracts/phase3/ladder.schema";
import { whatIfRequestSchema, whatIfSchema } from "@/common/contracts/phase3/what-if.schema";
import { designVersionSchema } from "@/common/contracts/phase3/version.schema";
import {
  restoreVersionRequestSchema,
  runSummarySchema,
} from "@/common/contracts/phase3/history.schema";
import { comparisonSchema } from "@/common/contracts/phase3/compare.schema";
import { reportSchema } from "@/common/contracts/phase3/report.schema";
import {
  createReportSchema,
  inboxDetailSchema,
  inboxItemSchema,
  inboxPageSchema,
  messageRequestSchema,
  reportContextSchema,
  reportDetailSchema,
  reportSummarySchema,
  supportAgentSchema,
  supportMessageRequestSchema,
  ticketUpdateSchema,
} from "@/common/contracts/phase3/support.schema";
import { metricsExportSchema } from "@/common/contracts/phase3/admin-metrics.schema";
import { adminMetricsSchema } from "@/common/contracts/phase3/admin-metrics.schema";
import { roleDirectorySchema, accountRolesSchema, adminUserSchema, auditEntrySchema, grantRoleRequestSchema, roleChangeSchema, statusChangeSchema } from "@/common/contracts/phase3/roles.schema";
import { challengeSchema, createChallengeRequestSchema, patchChallengeRequestSchema } from "@/common/contracts/phase3/challenges.schema";
import { createCommentRequestSchema, createReviewRequestSchema, editCommentRequestSchema, ownerReplyRequestSchema, reviewCommentSchema, reviewGrantSchema, reviewItemSchema, reviewViewSchema } from "@/common/contracts/phase3/reviews.schema";
import { galleryDetailSchema, galleryListSchema, galleryPostSchema, galleryRemixSchema, galleryUnpublishedSchema, publishRequestSchema } from "@/common/contracts/phase3/gallery.schema";
import { createShareRequestSchema, openShareRequestSchema, shareCreatedSchema, shareSchema, sharedViewSchema } from "@/common/contracts/phase3/share.schema";
import { archiveStateSchema, libraryListSchema } from "@/common/contracts/phase3/library.schema";
import {
  createNoteRequestSchema,
  designNoteSchema,
  patchNoteRequestSchema,
} from "@/common/contracts/phase3/notes.schema";
import { designSchema } from "@/common/contracts/phase2/api.schema";
import { errorResponseSchema } from "@/common/swagger/error-response.dto";
import { notificationsPageSchema, notificationPreferencesSchema, notificationPreferenceSchema, notificationReadSchema, notificationTargetSchema } from "@/common/contracts/phase3/notifications.schema";
import { savedReplyInputSchema,savedReplyEditSchema,savedReplyDeleteSchema,savedReplyPreviewRequestSchema,savedReplySchema,savedRepliesSchema,savedReplyPreviewSchema,savedReplyDeletedSchema,mergeRequestSchema,unmergeRequestSchema } from "@/common/contracts/phase3/support-extras.schema";
import { progressActivitySchema, progressDaySchema } from "@/common/contracts/phase3/progress.schema";
export function phase3OpenApi() {
  const models = {
    InvestigationCreate: investigationCreateSchema, InvestigationPlanRequest: investigationPlanRequestSchema,
    InvestigationExecute: investigationExecuteSchema, InvestigationRecord: investigationRecordSchema, InvestigationList: investigationListSchema,
    SocialRegistrationRequest:socialRegistrationSchema, SocialPasswordProofRequest:socialPasswordProofSchema, SocialProofRequest:socialProofRequestSchema, SocialReauthRequest:socialReauthRequestSchema, SocialPasswordRequest:socialPasswordRequestSchema, SocialDeleteRequest:socialDeleteRequestSchema,
    SocialProviders:providerAvailabilitySchema, SocialIdentities:identitiesSchema, SocialPending:pendingSocialSchema, SocialCompletion:completionSchema, SocialProof:proofSchema, SocialSession:socialSessionSchema, SocialRedirect:z.strictObject({url:z.string()}), SocialMutation:z.strictObject({disconnected:z.boolean()}), SocialInput:z.record(z.string(),z.unknown()),
    ProgressActivity: progressActivitySchema, ProgressActivityDay: progressDaySchema,
    SavedReplyInput:savedReplyInputSchema,SavedReplyEdit:savedReplyEditSchema,SavedReplyDelete:savedReplyDeleteSchema,
    SavedReplyPreviewRequest:savedReplyPreviewRequestSchema,SavedReply:savedReplySchema,SavedReplies:savedRepliesSchema,SavedReplyPreview:savedReplyPreviewSchema,SavedReplyDeleted:savedReplyDeletedSchema,
    SupportMergeRequest:mergeRequestSchema,SupportUnmergeRequest:unmergeRequestSchema,
    NotificationsPage: notificationsPageSchema,
    NotificationPreferences: notificationPreferencesSchema,
    NotificationPreference: notificationPreferenceSchema,
    NotificationRead: notificationReadSchema,
    NotificationTarget: notificationTargetSchema,
    NotificationCount: z.strictObject({unreadCount:z.number().int().nonnegative()}),
    PublicChallengeList: publicChallengeListSchema,
    PublicChallenge: publicChallengeSchema,
    ChallengeAttempt: attemptSchema,
    ChallengeAttemptView: attemptViewSchema,
    SubmitAttempt: submitAttemptSchema,
    ChallengeSubmission: submissionSchema,
    ChallengeProgress: challengeProgressSchema,
    ChallengeFeedback: feedbackSchema,
    ProfileUpdate: profileUpdateSchema,
    PasswordChange: passwordChangeSchema,
    DeleteAccount: deleteAccountSchema,
    AccountExport: accountExportSchema,
    AccountUser: userResponseSchema,
    AccountSession: authSessionSchema,
    CreateChallengeFeedbackRequest: createFeedbackRequestSchema,
    InstructorSubmissionList: instructorSubmissionListSchema,
    InstructorSubmissionDetail: instructorSubmissionDetailSchema,

    AiRequest: aiRequestSchema,
    AiResult: aiResultSchema,
    AiJob: aiJobSchema,
    AiEvidence: aiEvidenceSchema,
    AcceptedAiJob: aiAcceptedSchema,
    AiReadiness: aiReadinessSchema,
    FixesRequest: fixesRequestSchema,
    DesignFixes: fixesSchema,
    LadderRequest: ladderRequestSchema,
    DesignLadder: ladderSchema,
    WhatIfRequest: whatIfRequestSchema,
    DesignWhatIf: whatIfSchema,
    ChatRequest: chatRequestSchema,
    ChatReply: chatReplySchema,
    ChatStatus: chatStatusSchema,
    AiTasksReadiness: aiTasksReadinessSchema,
    AiDescribeRequest: aiDescribeRequestSchema,
    AiDescribePrepared: aiDescribePreparedSchema,
    AiFixIntentRequest: aiFixIntentRequestSchema,
    AiFixIntent: aiFixIntentSchema,
    AiWhatIfRequest: aiWhatIfRequestSchema,
    AiWhatIf: aiWhatIfSchema,
    DesignVersion: designVersionSchema,
    RestoreVersionRequest: restoreVersionRequestSchema,
    RunSummary: runSummarySchema,
    DesignNote: designNoteSchema,
    Comparison: comparisonSchema,
    DesignReport: reportSchema,
    CreateShareRequest: createShareRequestSchema,
    OpenShareRequest: openShareRequestSchema,
    ShareLink: shareSchema,
    ShareCreated: shareCreatedSchema,
    SharedView: sharedViewSchema,
    GalleryPublishRequest: publishRequestSchema,
    GalleryPost: galleryPostSchema,
    GalleryList: galleryListSchema,
    GalleryDetail: galleryDetailSchema,
    GalleryRemix: galleryRemixSchema,
    GalleryUnpublished: galleryUnpublishedSchema,
    AccountRoles: accountRolesSchema,
    GrantRoleRequest: grantRoleRequestSchema,
    AdminUser: adminUserSchema,
    AdminRoleDirectory: roleDirectorySchema,
    AdminMetrics: adminMetricsSchema,
    AdminMetricsExport: metricsExportSchema,
    ReportContext: reportContextSchema,
    CreateReportRequest: createReportSchema,
    ReportMessageRequest: messageRequestSchema,
    SupportMessageRequest: supportMessageRequestSchema,
    TicketUpdate: ticketUpdateSchema,
    ReportSummary: reportSummarySchema,
    ReportDetail: reportDetailSchema,
    InboxItem: inboxItemSchema,
    InboxDetail: inboxDetailSchema,
    InboxPage: inboxPageSchema,
    SupportAgent: supportAgentSchema,
    StatusChange: statusChangeSchema,
    CreateReviewRequest: createReviewRequestSchema,
    ReviewGrant: reviewGrantSchema,
    ReviewItem: reviewItemSchema,
    ReviewView: reviewViewSchema,
    CreateCommentRequest: createCommentRequestSchema,
    EditCommentRequest: editCommentRequestSchema,
    OwnerReplyRequest: ownerReplyRequestSchema,
    ReviewComment: reviewCommentSchema,
    Challenge: challengeSchema,
    CreateChallengeRequest: createChallengeRequestSchema,
    PatchChallengeRequest: patchChallengeRequestSchema,
    RoleChange: roleChangeSchema,
    AuditEntry: auditEntrySchema,
    DesignLibraryList: libraryListSchema,
    ArchiveState: archiveStateSchema,
    // Distinct component name keeps the frozen phase 2 "Design" schema untouched.
    DuplicatedDesign: designSchema,
    CreateNoteRequest: createNoteRequestSchema,
    PatchNoteRequest: patchNoteRequestSchema,
    // A distinct component name keeps the frozen phase 2 "Design" schema untouched.
    RestoredDesign: designSchema,
    Error: errorResponseSchema,
  };
  const schemas = Object.fromEntries(
    Object.entries(models).map(([name, schema]) => [
      name,
      z.toJSONSchema(schema),
    ]),
  );
  const ref = (name: string) => ({ $ref: "#/components/schemas/" + name });
  const content = (schema: unknown) => ({ "application/json": { schema } });
  const envelope = (name: string) => ({
    type: "object",
    required: ["data"],
    properties: { data: ref(name) },
  });
  const parameter = {
    name: "id",
    in: "path",
    required: true,
    schema: { type: "string", format: "uuid" },
  };
  function operation(
    operationId: string,
    result: string,
    request: boolean | string = false,
  ) {
    const requestName = typeof request === "string" ? request : request ? "AiRequest" : null;
    return {
      operationId,
      security: [{ bearer: [] }],
      "x-implementation-status": "implemented",
      ...(requestName
        ? {
            requestBody: { required: true, content: content(ref(requestName)) },
          }
        : {}),
      responses: {
        200: {
          description: "Success or retained terminal replay",
          content: content(envelope(result)),
        },
        ...(request === true
          ? {
              202: {
                description: "Accepted durable local job; poll statusUrl",
                content: content(envelope(result)),
              },
            }
          : {}),
        ...Object.fromEntries(
          [401, 403, 404, 409, 422, 429, 500, 503].map((code) => [
            code,
            { description: "Stable API error", content: content(ref("Error")) },
          ]),
        ),
      },
    };
  }
  const withStatus = (op: ReturnType<typeof operation>, status: "201" | "204") => ({...op, responses:Object.fromEntries(Object.entries(op.responses).map(([key,value])=>key==="200"?[status,status==="204"?{description:"Account deleted"}:value]:[key,value]))});
  return {
    openapi: "3.1.0",
    info: {
      title: "StressForge M11 experimental AI foundation",
      version: "1.0.0",
      description:
        "Opt-in backend only. M10 quality gate failed; model prose remains experimental. No AI UI or mutation endpoint.",
    },
    paths: {
      "/v1/auth/{provider}/start": {get:{operationId:"startSocialLogin",security:[],parameters:[{name:"provider",in:"path",required:true,schema:{type:"string",enum:["google","github"]}},{name:"next",in:"query",schema:{type:"string"}}],responses:{303:{description:"Redirect to provider"},503:{description:"Provider not configured or unavailable",content:content(ref("Error"))}}}},
      "/v1/auth/{provider}/callback": {get:{operationId:"completeSocialProvider",security:[],parameters:[{name:"provider",in:"path",required:true,schema:{type:"string",enum:["google","github"]}},...(["state","code","error"] as const).map(name=>({name,in:"query",schema:{type:"string"}}))],responses:{303:{description:"Redirect to safe completion, consent or local error page; no session tokens in URL"}}}},
      "/v1/auth/providers": {get:{...operation("socialProviders","SocialProviders"),security:[]}},
      "/v1/auth/oauth/identities": {get:operation("socialIdentities","SocialIdentities")},
      "/v1/auth/oauth/pending": {get:{...operation("socialPending","SocialPending"),security:[]}},
      "/v1/auth/oauth/completion": {post:{...operation("socialCompletion","SocialCompletion"),security:[]}},
      "/v1/auth/oauth/register": {post:{...withStatus(operation("socialRegister","SocialSession","SocialRegistrationRequest"),"201"),security:[]}},
      "/v1/auth/reauthenticate": {post:operation("socialPasswordReauth","SocialProof","SocialPasswordProofRequest")},
      "/v1/auth/oauth/password": {post:operation("socialSetPassword","SocialSession","SocialPasswordRequest")},
      "/v1/auth/oauth/delete": {post:withStatus(operation("socialDeleteAccount","SocialMutation","SocialDeleteRequest"),"204")},
      ...Object.fromEntries(["link","reauth","unlink"].map(action=>["/v1/auth/oauth/{provider}/"+action,{post:{...operation("social"+action,action==="unlink"?"SocialMutation":"SocialRedirect",action==="reauth"?"SocialReauthRequest":"SocialProofRequest"),parameters:[{name:"provider",in:"path",required:true,schema:{type:"string",enum:["google","github"]}}]}}])),
      "/v1/progress/activity": { get: operation("getMyActivity", "ProgressActivity") },
      "/v1/progress/activity/day": { get: { ...operation("getMyActivityDay", "ProgressActivityDay"), parameters:[{name:"date",in:"query",required:true,schema:{type:"string",format:"date"}}] } },
      "/v1/challenges": {
        get: {
          ...operation("listPublishedChallenges", "PublicChallengeList"),
        },
      },
      "/v1/challenges/{id}": {
        get: {
          ...operation("getPublishedChallenge", "PublicChallenge"),
          parameters: [parameter],
        },
      },
      "/v1/challenges/{id}/attempt": {
        post: {
          ...operation("startChallengeAttempt", "ChallengeAttempt"),
          parameters: [parameter],
        },
      },
      "/v1/attempts/{id}": {
        get: {
          ...operation("getChallengeAttempt", "ChallengeAttemptView"),
          parameters: [parameter],
        },
      },
      "/v1/attempts/{id}/submissions": {
        post: {
          ...operation(
            "submitChallengeAttempt",
            "ChallengeSubmission",
            "SubmitAttempt",
          ),
          parameters: [parameter],
          responses: {
            ...operation(
              "submitChallengeAttempt",
              "ChallengeSubmission",
              "SubmitAttempt",
            ).responses,
            202: {
              description: "Accepted or idempotent replay",
              content: content(envelope("ChallengeSubmission")),
            },
          },
        },
      },
      "/v1/progress/challenges": {
        get: operation("getChallengeProgress", "ChallengeProgress"),
      },

      "/v1/ai/readiness": { get: operation("aiReadiness", "AiReadiness") },
      "/v1/ai/investigations": { get: operation("listInvestigations", "InvestigationList"), post: operation("createInvestigation", "InvestigationRecord", "InvestigationCreate") },
      "/v1/ai/investigations/{id}": { parameters: [parameter], get: operation("getInvestigation", "InvestigationRecord") },
      "/v1/ai/investigations/{id}/plan": { parameters: [parameter], post: operation("saveInvestigationPlan", "InvestigationRecord", "InvestigationPlanRequest") },
      "/v1/ai/investigations/{id}/execute": { parameters: [parameter], post: operation("executeInvestigation", "InvestigationRecord", "InvestigationExecute") },
      "/v1/ai/investigations/{id}/cancel": { parameters: [parameter], post: operation("cancelInvestigation", "InvestigationRecord") },
      "/v1/ai/chat": { post: operation("askStressForgeAssistant", "ChatReply", "ChatRequest") },
      "/v1/ai/chat/status": { get: operation("stressForgeAssistantStatus", "ChatStatus") },
      "/v1/ai/tasks/readiness": { get: operation("getAiTasksReadiness", "AiTasksReadiness") },
      "/v1/ai/tasks/describe": { post: operation("describeDesignWithAi", "AiDescribePrepared", "AiDescribeRequest") },
      "/v1/ai/tasks/fix-intent": { post: operation("interpretFixGoalWithAi", "AiFixIntent", "AiFixIntentRequest") },
      "/v1/ai/tasks/what-if": { post: operation("interpretWhatIfWithAi", "AiWhatIf", "AiWhatIfRequest") },
      "/v1/ai/jobs": { post: operation("submitAiJob", "AcceptedAiJob", true) },
      "/v1/ai/jobs/{id}": {
        get: { ...operation("getAiJob", "AiJob"), parameters: [parameter] },
      },
      "/v1/ai/jobs/{id}/evidence": {
        get: {
          ...operation("getAiJobEvidence", "AiEvidence"),
          parameters: [parameter],
        },
      },
      "/v1/ai/jobs/{id}/cancel": {
        post: { ...operation("cancelAiJob", "AiJob"), parameters: [parameter] },
      },
      "/v1/library/designs": {
        get: {
          ...operation("listDesignLibrary", "DesignLibraryList"),
          parameters: [
            { name: "q", in: "query", schema: { type: "string", maxLength: 100 } },
            { name: "sort", in: "query", schema: { type: "string", enum: ["updated", "name", "lastRun"], default: "updated" } },
            { name: "verdict", in: "query", schema: { type: "string", enum: ["pass", "strained", "fail", "none"] } },
            { name: "archived", in: "query", schema: { type: "string", enum: ["active", "archived", "all"], default: "active" } },
            { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
            { name: "pageSize", in: "query", schema: { type: "integer", minimum: 1, maximum: 50, default: 20 } },
          ],
          responses: {
            ...operation("listDesignLibrary", "DesignLibraryList").responses,
            200: { description: "Owned designs with filters, sorting and paging", content: content(ref("DesignLibraryList")) },
          },
        },
      },
      "/v1/designs/{id}/duplicate": {
        post: {
          ...operation("duplicateDesign", "DuplicatedDesign"),
          parameters: [parameter],
          responses: {
            ...Object.fromEntries(Object.entries(operation("duplicateDesign", "DuplicatedDesign").responses).filter(([code]) => code !== "200")),
            201: { description: "A new design with the same content, revision 1", content: content(envelope("DuplicatedDesign")) },
          },
        },
      },
      "/v1/designs/{id}/archive": {
        post: { ...operation("archiveDesign", "ArchiveState"), parameters: [parameter] },
      },
      "/v1/designs/{id}/unarchive": {
        post: { ...operation("unarchiveDesign", "ArchiveState"), parameters: [parameter] },
      },
      "/v1/designs/{id}/shares": {
        get: {
          ...operation("listDesignShares", "ShareLink"),
          parameters: [parameter],
          responses: {
            ...operation("listDesignShares", "ShareLink").responses,
            200: {
              description: "Links for this design, newest first (at most 50). Never includes a secret.",
              content: content({ type: "object", required: ["data"], properties: { data: { type: "array", items: ref("ShareLink"), maxItems: 50 } } }),
            },
          },
        },
        post: {
          ...operation("createDesignShare", "ShareCreated", "CreateShareRequest"),
          parameters: [parameter],
          responses: {
            ...Object.fromEntries(Object.entries(operation("createDesignShare", "ShareCreated", "CreateShareRequest").responses).filter(([code]) => code !== "200")),
            201: { description: "The new link. The secret is shown only in this response.", content: content(envelope("ShareCreated")) },
          },
        },
      },
      "/v1/designs/{id}/shares/{shareId}/revoke": {
        post: {
          ...operation("revokeDesignShare", "ShareLink"),
          parameters: [parameter, { name: "shareId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        },
      },
      "/v1/designs/{id}/reviews": {
        get: {
          ...operation("listDesignReviews", "ReviewGrant"),
          parameters: [parameter],
          responses: {
            ...operation("listDesignReviews", "ReviewGrant").responses,
            200: {
              description: "Reviews of this design, newest first (at most 50)",
              content: content({ type: "object", required: ["data"], properties: { data: { type: "array", items: ref("ReviewGrant"), maxItems: 50 } } }),
            },
          },
        },
        post: {
          ...operation("createDesignReview", "ReviewGrant", "CreateReviewRequest"),
          parameters: [parameter],
          responses: {
            ...Object.fromEntries(Object.entries(operation("createDesignReview", "ReviewGrant", "CreateReviewRequest").responses).filter(([code]) => code !== "200")),
            201: { description: "The new review grant", content: content(envelope("ReviewGrant")) },
          },
        },
      },
      "/v1/designs/{id}/reviews/{grantId}/revoke": {
        post: {
          ...operation("revokeDesignReview", "ReviewGrant"),
          parameters: [parameter, { name: "grantId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        },
      },
      "/v1/designs/{id}/gallery": {
        post: {
          ...operation("publishToGallery", "GalleryPost", "GalleryPublishRequest"),
          parameters: [parameter],
          responses: {
            ...Object.fromEntries(Object.entries(operation("publishToGallery", "GalleryPost", "GalleryPublishRequest").responses).filter(([code]) => code !== "200")),
            201: { description: "The published post, a frozen snapshot of one revision and one completed run", content: content(envelope("GalleryPost")) },
          },
        },
      },
      "/v1/gallery": {
        get: {
          ...operation("listGallery", "GalleryList"),
          parameters: ["q", "verdict", "tag", "mine", "bottleneck", "like", "page", "pageSize"].map((name) => ({ name, in: "query", required: false, schema: { type: "string" } })),
        },
      },
      "/v1/gallery/{id}": {
        get: { ...operation("getGalleryPost", "GalleryDetail"), parameters: [parameter] },
      },
      "/v1/gallery/{id}/unpublish": {
        post: { ...operation("unpublishGalleryPost", "GalleryUnpublished"), parameters: [parameter] },
      },
      "/v1/gallery/{id}/remix": {
        post: {
          ...operation("remixGalleryPost", "GalleryRemix"),
          parameters: [parameter],
          responses: {
            ...Object.fromEntries(Object.entries(operation("remixGalleryPost", "GalleryRemix").responses).filter(([code]) => code !== "200")),
            201: { description: "A new private design copied from the post, with credit to the original", content: content(envelope("GalleryRemix")) },
          },
        },
      },
      "/v1/reviews/shared-with-me": {
        get: {
          ...operation("listSharedWithMe", "ReviewItem"),
          responses: {
            ...operation("listSharedWithMe", "ReviewItem").responses,
            200: {
              description: "Designs shared with the signed-in Reviewer, newest first (at most 100)",
              content: content({ type: "object", required: ["data"], properties: { data: { type: "array", items: ref("ReviewItem"), maxItems: 100 } } }),
            },
          },
        },
      },
      "/v1/instructor/challenges": {
        get: {
          ...operation("listMyChallenges", "Challenge"),
          responses: {
            ...operation("listMyChallenges", "Challenge").responses,
            200: {
              description: "The signed-in Instructor's own challenges, most recently changed first (at most 100)",
              content: content({ type: "object", required: ["data"], properties: { data: { type: "array", items: ref("Challenge"), maxItems: 100 } } }),
            },
          },
        },
        post: {
          ...operation("createChallenge", "Challenge", "CreateChallengeRequest"),
          responses: {
            ...Object.fromEntries(Object.entries(operation("createChallenge", "Challenge", "CreateChallengeRequest").responses).filter(([code]) => code !== "200")),
            201: { description: "The new draft challenge", content: content(envelope("Challenge")) },
          },
        },
      },
      "/v1/instructor/challenges/{id}": {
        get: { ...operation("getMyChallenge", "Challenge"), parameters: [parameter] },
        patch: { ...operation("updateMyChallenge", "Challenge", "PatchChallengeRequest"), parameters: [parameter] },
      },
      "/v1/instructor/challenges/{id}/publish": {
        post: { ...operation("publishChallenge", "Challenge"), parameters: [parameter] },
      },
      "/v1/instructor/challenges/{id}/archive": {
        post: { ...operation("archiveChallenge", "Challenge"), parameters: [parameter] },
      },
      "/v1/account/profile": {
        patch: operation("updateMyProfile", "AccountUser", "ProfileUpdate"),
      },
      "/v1/account/export": {
        get: operation("exportMyAccount", "AccountExport"),
      },
      "/v1/account/delete": {
        post: {
          ...operation("deleteMyAccount", "AccountUser", "DeleteAccount"),
          responses: {
            ...Object.fromEntries(Object.entries(operation("deleteMyAccount", "AccountUser", "DeleteAccount").responses).filter(([code]) => code !== "200")),
            204: { description: "The account and everything that belonged only to it is deleted" },
          },
        },
      },
      "/v1/auth/password": {
        post: operation("changeMyPassword", "AccountSession", "PasswordChange"),
      },
      "/v1/instructor/challenges/{id}/submissions": {
        get: { ...operation("listChallengeSubmissions", "InstructorSubmissionList"), parameters: [parameter] },
      },
      "/v1/instructor/submissions/{id}": {
        get: { ...operation("getChallengeSubmission", "InstructorSubmissionDetail"), parameters: [parameter] },
      },
      "/v1/instructor/submissions/{id}/feedback": {
        post: {
          ...operation("addSubmissionFeedback", "ChallengeFeedback", "CreateChallengeFeedbackRequest"),
          parameters: [parameter],
          responses: {
            ...Object.fromEntries(Object.entries(operation("addSubmissionFeedback", "ChallengeFeedback", "CreateChallengeFeedbackRequest").responses).filter(([code]) => code !== "200")),
            201: { description: "The new feedback note", content: content(envelope("ChallengeFeedback")) },
          },
        },
      },
      "/v1/instructor/challenges/{id}/duplicate": {
        post: {
          ...operation("duplicateChallenge", "Challenge"),
          parameters: [parameter],
          responses: {
            ...Object.fromEntries(Object.entries(operation("duplicateChallenge", "Challenge").responses).filter(([code]) => code !== "200")),
            201: { description: "The new draft copy", content: content(envelope("Challenge")) },
          },
        },
      },
      "/v1/reviews/{id}/comments": {
        get: {
          ...operation("listReviewComments", "ReviewComment"),
          parameters: [parameter],
          responses: {
            ...operation("listReviewComments", "ReviewComment").responses,
            200: {
              description: "The thread on a review shared with the signed-in Reviewer, oldest first (at most 50)",
              content: content({ type: "object", required: ["data"], properties: { data: { type: "array", items: ref("ReviewComment"), maxItems: 50 } } }),
            },
          },
        },
        post: {
          ...operation("addReviewComment", "ReviewComment", "CreateCommentRequest"),
          parameters: [parameter],
          responses: {
            ...Object.fromEntries(Object.entries(operation("addReviewComment", "ReviewComment", "CreateCommentRequest").responses).filter(([code]) => code !== "200")),
            201: { description: "The new comment", content: content(envelope("ReviewComment")) },
          },
        },
      },
      "/v1/reviews/{id}/comments/{commentId}": {
        patch: {
          ...operation("editReviewComment", "ReviewComment", "EditCommentRequest"),
          parameters: [parameter, { name: "commentId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        },
        delete: {
          ...operation("removeReviewComment", "ReviewComment"),
          parameters: [parameter, { name: "commentId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        },
      },
      "/v1/designs/{id}/reviews/{grantId}/comments": {
        get: {
          ...operation("listOwnerReviewComments", "ReviewComment"),
          parameters: [parameter, { name: "grantId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
          responses: {
            ...operation("listOwnerReviewComments", "ReviewComment").responses,
            200: {
              description: "The thread on one of the owner's reviews, oldest first (at most 50), readable even after the review is stopped",
              content: content({ type: "object", required: ["data"], properties: { data: { type: "array", items: ref("ReviewComment"), maxItems: 50 } } }),
            },
          },
        },
        post: {
          ...operation("replyToReviewComment", "ReviewComment", "OwnerReplyRequest"),
          parameters: [parameter, { name: "grantId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
          responses: {
            ...Object.fromEntries(Object.entries(operation("replyToReviewComment", "ReviewComment", "OwnerReplyRequest").responses).filter(([code]) => code !== "200")),
            201: { description: "The new reply", content: content(envelope("ReviewComment")) },
          },
        },
      },
      "/v1/reviews/{id}": {
        get: { ...operation("getSharedReview", "ReviewView"), parameters: [parameter] },
      },
      "/v1/account/roles": {
        get: operation("getAccountRoles", "AccountRoles"),
      },
      "/v1/support/reports": {
        get: {
          ...operation("listMyReports", "ReportSummary"),
          responses: {
            ...operation("listMyReports", "ReportSummary").responses,
            200: { description: "The account's own reports, newest first (at most 100)", content: content({ type: "object", required: ["data"], properties: { data: { type: "array", items: ref("ReportSummary"), maxItems: 100 } } }) },
          },
        },
        post: {
          ...operation("createReport", "ReportDetail", "CreateReportRequest"),
          responses: { ...operation("createReport", "ReportDetail", "CreateReportRequest").responses, 201: { description: "The report was received", content: content(envelope("ReportDetail")) } },
        },
      },
      "/v1/support/reports/{id}": {
        get: { ...operation("getMyReport", "ReportDetail"), parameters: [parameter] },
      },
      "/v1/support/reports/{id}/messages": {
        post: {
          ...operation("addReportMessage", "ReportDetail", "ReportMessageRequest"),
          parameters: [parameter],
          responses: { ...operation("addReportMessage", "ReportDetail", "ReportMessageRequest").responses, 201: { description: "The message was added", content: content(envelope("ReportDetail")) } },
        },
      },
      "/v1/support/saved-replies": {
        get:operation("listSavedReplies","SavedReplies"),
        post:{...operation("createSavedReply","SavedReply","SavedReplyInput"),responses:{...operation("createSavedReply","SavedReply","SavedReplyInput").responses,201:{description:"Created",content:content(envelope("SavedReply"))}}},
      },
      "/v1/support/saved-replies/{id}": {
        patch:{...operation("editSavedReply","SavedReply","SavedReplyEdit"),parameters:[parameter]},
        delete:{...operation("deleteSavedReply","SavedReplyDeleted","SavedReplyDelete"),parameters:[parameter]},
      },
      "/v1/support/saved-replies/{id}/preview": {post:{...operation("previewSavedReply","SavedReplyPreview","SavedReplyPreviewRequest"),parameters:[parameter]}},
      "/v1/support/inbox/{id}/merge": {post:{...operation("mergeSupportReport","InboxDetail","SupportMergeRequest"),parameters:[parameter]}},
      "/v1/support/inbox/{id}/unmerge": {post:{...operation("unmergeSupportReport","InboxDetail","SupportUnmergeRequest"),parameters:[parameter]}},
      "/v1/support/agents": {
        get: {
          ...operation("listSupportAgents", "SupportAgent"),
          responses: {
            ...operation("listSupportAgents", "SupportAgent").responses,
            200: { description: "Accounts that hold the Support role", content: content({ type: "object", required: ["data"], properties: { data: { type: "array", items: ref("SupportAgent"), maxItems: 200 } } }) },
          },
        },
      },
      "/v1/support/inbox": {
        get: {
          ...operation("listInbox", "InboxPage"),
          parameters: [
            { name: "status", in: "query", schema: { type: "string", enum: ["open", "in_progress", "waiting", "resolved"] } },
            { name: "category", in: "query", schema: { type: "string", enum: ["bug", "wrong_result", "account", "performance", "idea", "other"] } },
            { name: "priority", in: "query", schema: { type: "string", enum: ["low", "normal", "high", "urgent"] } },
            { name: "assignee", in: "query", description: "me, none, or a Support account id", schema: { type: "string" } },
            { name: "q", in: "query", description: "Part of a title or body, or a reference such as SF-1042", schema: { type: "string", minLength: 1, maxLength: 100 } },
            { name: "unread", in: "query", description: "Only reports that are unread for this account", schema: { type: "string", enum: ["true"] } },
            { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 50, default: 25 } },
            { name: "before", in: "query", schema: { type: "string", format: "date-time" } },
            { name: "beforeId", in: "query", schema: { type: "string", format: "uuid" } },
          ],
        },
      },
      "/v1/support/inbox/{id}": {
        get: { ...operation("getInboxReport", "InboxDetail"), parameters: [parameter] },
        patch: { ...operation("updateInboxReport", "InboxDetail", "TicketUpdate"), parameters: [parameter] },
      },
      "/v1/support/inbox/{id}/read": {
        post: {
          ...operation("markInboxReportRead", "InboxDetail"),
          parameters: [parameter],
          responses: {
            ...operation("markInboxReportRead", "InboxDetail").responses,
            200: { description: "Marked as read for this Support account", content: content({ type: "object", required: ["data"], properties: { data: { type: "object", required: ["read"], properties: { read: { type: "boolean", const: true } } } } }) },
          },
        },
      },
      "/v1/support/inbox/{id}/messages": {
        post: {
          ...operation("replyInboxReport", "InboxDetail", "SupportMessageRequest"),
          parameters: [parameter],
          responses: { ...operation("replyInboxReport", "InboxDetail", "SupportMessageRequest").responses, 201: { description: "The reply or note was added", content: content(envelope("InboxDetail")) } },
        },
      },
      "/v1/notifications": { get: {...operation("listNotifications","NotificationsPage"), parameters: [
        {name:"limit",in:"query",schema:{type:"integer",minimum:1,maximum:50,default:20}},
        {name:"before",in:"query",schema:{type:"string",format:"date-time"}},
        {name:"beforeId",in:"query",schema:{type:"string",format:"uuid"}},
      ]} },
      "/v1/notifications/unread-count": {get:operation("notificationCount","NotificationCount")},
      "/v1/notifications/preferences": {get:operation("getNotificationPreferences","NotificationPreferences"),patch:operation("setNotificationPreference","NotificationPreferences","NotificationPreference")},
      "/v1/notifications/read-all": {post:operation("readAllNotifications","NotificationRead")},
      "/v1/notifications/{id}/read": {post:{...operation("readNotification","NotificationRead"),parameters:[parameter]}},
      "/v1/notifications/{id}/open": {post:{...operation("openNotification","NotificationTarget"),parameters:[parameter]}},
      "/v1/admin/metrics/export": {
        get: { ...operation("exportAdminMetrics", "AdminMetricsExport"), parameters: [
          { name: "format", in: "query", required: true, schema: { type: "string", enum: ["csv", "json"] } },
          { name: "snapshot", in: "query", required: true, schema: { type: "string", pattern: "^[a-f0-9]{64}$" } },
          { name: "purpose", in: "query", required: false, schema: { type: "string", enum: ["download", "pdf"], default: "download" } },
        ] },
      },
      "/v1/admin/metrics": {
        get: operation("getAdminMetrics", "AdminMetrics"),
      },
      "/v1/admin/users/privileged": {
        get: {...operation("listRoleHolders","AdminRoleDirectory"),parameters:[
          {name:"role",in:"query",schema:{type:"string",enum:["instructor","support","admin"]}},
          {name:"limit",in:"query",schema:{type:"integer",minimum:1,maximum:20,default:12}},
          {name:"before",in:"query",schema:{type:"string",format:"date-time"}},
          {name:"beforeId",in:"query",schema:{type:"string",format:"uuid"}},
        ]},
      },
      "/v1/admin/users": {
        get: {
          ...operation("searchAdminUsers", "AdminUser"),
          parameters: [
            { name: "q", in: "query", required: true, schema: { type: "string", minLength: 2, maxLength: 100 } },
            { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 20, default: 10 } },
          ],
          responses: {
            ...operation("searchAdminUsers", "AdminUser").responses,
            200: {
              description: "Matching accounts, newest first (at most 20)",
              content: content({ type: "object", required: ["data"], properties: { data: { type: "array", items: ref("AdminUser"), maxItems: 20 } } }),
            },
          },
        },
      },
      "/v1/admin/users/{id}/suspend": {
        post: { ...operation("suspendUser", "StatusChange"), parameters: [parameter] },
      },
      "/v1/admin/users/{id}/restore": {
        post: { ...operation("restoreUser", "StatusChange"), parameters: [parameter] },
      },
      "/v1/admin/users/lookup": {
        get: {
          ...operation("lookupAdminUser", "AdminUser"),
          parameters: [{ name: "email", in: "query", required: true, schema: { type: "string", minLength: 3, maxLength: 254 } }],
        },
      },
      "/v1/admin/users/{id}/roles": {
        get: { ...operation("listUserRoles", "RoleChange"), parameters: [parameter] },
        post: { ...operation("grantUserRole", "RoleChange", "GrantRoleRequest"), parameters: [parameter] },
      },
      "/v1/admin/users/{id}/roles/{role}": {
        delete: {
          ...operation("revokeUserRole", "RoleChange"),
          parameters: [parameter, { name: "role", in: "path", required: true, schema: { type: "string", enum: ["instructor", "reviewer", "support", "admin"] } }],
        },
      },
      "/v1/admin/audit": {
        get: {
          ...operation("listRoleAudit", "AuditEntry"),
          parameters: [
            { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 50, default: 20 } },
            { name: "before", in: "query", schema: { type: "string", format: "date-time" } },
            { name: "beforeId", in: "query", schema: { type: "string", format: "uuid" } },
          ],
          responses: {
            ...operation("listRoleAudit", "AuditEntry").responses,
            200: {
              description: "Role changes, newest first (at most 50 per page)",
              content: content({ type: "object", required: ["data"], properties: { data: { type: "array", items: ref("AuditEntry"), maxItems: 50 } } }),
            },
          },
        },
      },
      "/v1/shares/open": {
        post: {
          ...operation("openSharedView", "SharedView", "OpenShareRequest"),
          security: [],
        },
      },
      "/v1/designs/{id}/report": {
        get: {
          ...operation("getDesignReport", "DesignReport"),
          parameters: [
            parameter,
            { name: "revision", in: "query", schema: { type: "integer", minimum: 1 } },
            { name: "run", in: "query", schema: { type: "string", format: "uuid" } },
          ],
        },
      },
      "/v1/designs/{id}/compare": {
        get: {
          ...operation("compareDesignVersions", "Comparison"),
          parameters: [
            parameter,
            { name: "a", in: "query", required: true, schema: { type: "integer", minimum: 1 } },
            { name: "b", in: "query", required: true, schema: { type: "integer", minimum: 1 } },
            { name: "runA", in: "query", schema: { type: "string", format: "uuid" } },
            { name: "runB", in: "query", schema: { type: "string", format: "uuid" } },
          ],
        },
      },
      "/v1/designs/{id}/notes": {
        get: {
          ...operation("listDesignNotes", "DesignNote"),
          parameters: [parameter],
          responses: {
            ...operation("listDesignNotes", "DesignNote").responses,
            200: {
              description: "Notes for this design, newest first (at most 100)",
              content: content({
                type: "object",
                required: ["data"],
                properties: { data: { type: "array", items: ref("DesignNote"), maxItems: 100 } },
              }),
            },
          },
        },
        post: {
          ...operation("createDesignNote", "DesignNote", "CreateNoteRequest"),
          parameters: [parameter],
          responses: {
            ...Object.fromEntries(
              Object.entries(operation("createDesignNote", "DesignNote", "CreateNoteRequest").responses).filter(
                ([code]) => code !== "200",
              ),
            ),
            201: { description: "The saved note", content: content(envelope("DesignNote")) },
          },
        },
      },
      "/v1/designs/{id}/notes/{noteId}": {
        patch: {
          ...operation("patchDesignNote", "DesignNote", "PatchNoteRequest"),
          parameters: [
            parameter,
            { name: "noteId", in: "path", required: true, schema: { type: "string", format: "uuid" } },
          ],
        },
        delete: {
          ...operation("deleteDesignNote", "DesignNote"),
          parameters: [
            parameter,
            { name: "noteId", in: "path", required: true, schema: { type: "string", format: "uuid" } },
          ],
          responses: {
            ...Object.fromEntries(
              Object.entries(operation("deleteDesignNote", "DesignNote").responses).filter(([code]) => code !== "200"),
            ),
            204: { description: "Deleted" },
          },
        },
      },
      "/v1/designs/{id}/runs": {
        get: {
          ...operation("listDesignRuns", "RunSummary"),
          parameters: [
            parameter,
            { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 50, default: 20 } },
            { name: "before", in: "query", schema: { type: "string", format: "date-time" } },
          ],
          responses: {
            ...operation("listDesignRuns", "RunSummary").responses,
            200: {
              description: "Recorded runs of this design, newest first (cursor: before = createdAt)",
              content: content({
                type: "object",
                required: ["data"],
                properties: { data: { type: "array", items: ref("RunSummary") } },
              }),
            },
          },
        },
      },
      "/v1/designs/{id}/versions/{revision}/restore": {
        post: {
          ...operation("restoreDesignVersion", "RestoredDesign", "RestoreVersionRequest"),
          parameters: [
            parameter,
            { name: "revision", in: "path", required: true, schema: { type: "integer", minimum: 1 } },
          ],
          responses: {
            ...operation("restoreDesignVersion", "RestoredDesign", "RestoreVersionRequest").responses,
            200: {
              description: "The restored content, saved as a new revision",
              content: content(envelope("RestoredDesign")),
            },
          },
        },
      },
      "/v1/designs/{id}/ladder": {
        post: { ...operation("climbDesignLadder", "DesignLadder", "LadderRequest"), parameters: [parameter] },
      },
      "/v1/designs/{id}/what-if": {
        post: { ...operation("askDesignWhatIf", "DesignWhatIf", "WhatIfRequest"), parameters: [parameter] },
      },
      "/v1/designs/{id}/fixes": {
        post: { ...operation("suggestDesignFixes", "DesignFixes", "FixesRequest"), parameters: [parameter] },
      },
      "/v1/designs/{id}/versions": {
        get: {
          ...operation("listDesignVersions", "DesignVersion"),
          parameters: [
            parameter,
            {
              name: "beforeRevision",
              in: "query",
              schema: { type: "integer", minimum: 1 },
            },
            {
              name: "limit",
              in: "query",
              schema: { type: "integer", minimum: 1, maximum: 50, default: 20 },
            },
          ],
          responses: {
            ...operation("listDesignVersions", "DesignVersion").responses,
            200: {
              description:
                "Retained versions, descending revision (cursor pagination)",
              content: content({
                type: "object",
                required: ["data"],
                properties: {
                  data: { type: "array", items: ref("DesignVersion") },
                },
              }),
            },
          },
        },
      },
    },
    components: {
      securitySchemes: { bearer: { type: "http", scheme: "bearer" } },
      schemas,
    },
  };
}
