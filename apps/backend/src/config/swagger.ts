export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'PropertySphere Core API',
    version: '1.0.0',
    description:
      'Production-style Property Listings, Rental Lifecycle & Facility Management Platform REST API.',
  },
  servers: [{ url: '/api/v1', description: 'API v1 Base URL' }],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
    },
    schemas: {
      SuccessEnvelope: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          data: { type: 'object' },
          requestId: { type: 'string' },
        },
      },
      ErrorResponse: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: false },
          error: {
            type: 'object',
            properties: {
              code: { type: 'string', example: 'VALIDATION_ERROR' },
              message: { type: 'string' },
              details: { type: 'object' },
            },
          },
          requestId: { type: 'string' },
        },
      },
      LoginRequest: {
        type: 'object',
        required: ['email', 'password'],
        properties: {
          email: { type: 'string', format: 'email' },
          password: { type: 'string', minLength: 8 },
        },
      },
      PropertyInput: {
        type: 'object',
        required: ['name', 'propertyType', 'addressLine1', 'city', 'state', 'postalCode'],
        properties: {
          name: { type: 'string' },
          propertyType: { type: 'string', enum: ['APARTMENT', 'HOUSE', 'CONDO', 'TOWNHOUSE', 'COMMERCIAL', 'STUDIO', 'DUPLEX'] },
          addressLine1: { type: 'string' },
          city: { type: 'string' },
          state: { type: 'string' },
          postalCode: { type: 'string' },
          estimatedValue: { type: 'number' },
        },
      },
      UnitInput: {
        type: 'object',
        required: ['unitNumber', 'areaSqft', 'baseRent', 'securityDepositAmount'],
        properties: {
          unitNumber: { type: 'string' },
          bedrooms: { type: 'integer' },
          bathrooms: { type: 'number' },
          areaSqft: { type: 'integer' },
          baseRent: { type: 'number' },
          securityDepositAmount: { type: 'number' },
        },
      },
      ApplicationInput: {
        type: 'object',
        required: ['listingId', 'desiredMoveIn', 'monthlyIncome'],
        properties: {
          listingId: { type: 'string', format: 'uuid' },
          desiredMoveIn: { type: 'string', format: 'date' },
          leaseTermMonths: { type: 'integer', default: 12 },
          monthlyIncome: { type: 'number' },
          occupantsCount: { type: 'integer', default: 1 },
        },
      },
      LeaseInput: {
        type: 'object',
        required: ['unitId', 'startDate', 'endDate', 'monthlyRent', 'securityDeposit'],
        properties: {
          unitId: { type: 'string', format: 'uuid' },
          applicationId: { type: 'string', format: 'uuid' },
          startDate: { type: 'string', format: 'date' },
          endDate: { type: 'string', format: 'date' },
          monthlyRent: { type: 'number' },
          securityDeposit: { type: 'number' },
        },
      },
      PaymentInput: {
        type: 'object',
        required: ['leaseId', 'amount', 'idempotencyKey'],
        properties: {
          leaseId: { type: 'string', format: 'uuid' },
          rentScheduleId: { type: 'string', format: 'uuid' },
          amount: { type: 'number' },
          idempotencyKey: { type: 'string' },
          autoConfirmSandbox: { type: 'boolean', default: false },
        },
      },
      RefundInput: {
        type: 'object',
        required: ['amount', 'reason'],
        properties: {
          amount: { type: 'number' },
          reason: { type: 'string' },
          idempotencyKey: { type: 'string' },
        },
      },
    },
  },
  security: [{ bearerAuth: [] }],
  paths: {
    '/health': { get: { summary: 'Health check with DB, Redis, and FastAPI dependency status', security: [], responses: { '200': { description: 'OK' }, '503': { description: 'DB unreachable' } } } },
    '/auth/register': { post: { summary: 'Register user', security: [], responses: { '201': { description: 'Created' } } } },
    '/auth/login': {
      post: {
        summary: 'Login user',
        security: [],
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/LoginRequest' } } } },
        responses: { '200': { description: 'Authenticated' }, '401': { description: 'Unauthorized' } },
      },
    },
    '/auth/refresh': { post: { summary: 'Rotate refresh token', security: [], responses: { '200': { description: 'Rotated' } } } },
    '/auth/logout': { post: { summary: 'Logout and revoke refresh tokens', responses: { '200': { description: 'Logged out' } } } },
    '/auth/forgot-password': { post: { summary: 'Request password reset', security: [], responses: { '200': { description: 'Sent' } } } },
    '/auth/reset-password': { post: { summary: 'Reset password', security: [], responses: { '200': { description: 'Reset' } } } },
    '/auth/me': {
      get: { summary: 'Current user profile', responses: { '200': { description: 'User profile' } } },
      patch: { summary: 'Update current user & tenant profile', responses: { '200': { description: 'Updated profile' } } },
    },
    '/users': { get: { summary: 'List users (Admin)', responses: { '200': { description: 'Users list' } } } },
    '/users/{id}': { get: { summary: 'Get user details (Admin)', responses: { '200': { description: 'User details' } } } },
    '/users/{id}/roles': { patch: { summary: 'Update user roles (Admin)', responses: { '200': { description: 'Roles updated' } } } },
    '/users/{id}/status': { patch: { summary: 'Activate/deactivate user (Admin)', responses: { '200': { description: 'Status updated' } } } },
    '/properties': {
      get: { summary: 'List authorized properties', responses: { '200': { description: 'Paginated properties' } } },
      post: {
        summary: 'Create property (Owner/Admin)',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/PropertyInput' } } } },
        responses: { '201': { description: 'Property created' } },
      },
    },
    '/properties/{id}': {
      get: { summary: 'Get property details', responses: { '200': { description: 'Property details' } } },
      patch: { summary: 'Update property', responses: { '200': { description: 'Property updated' } } },
      delete: { summary: 'Soft delete property', responses: { '200': { description: 'Property archived' } } },
    },
    '/properties/{id}/brokers': { post: { summary: 'Assign broker to property', responses: { '201': { description: 'Broker assigned' } } } },
    '/properties/{propertyId}/units': {
      get: { summary: 'List property units', responses: { '200': { description: 'Units' } } },
      post: {
        summary: 'Create unit',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/UnitInput' } } } },
        responses: { '201': { description: 'Unit created' } },
      },
    },
    '/units/{id}': {
      get: { summary: 'Get unit details', responses: { '200': { description: 'Unit' } } },
      patch: { summary: 'Update unit', responses: { '200': { description: 'Updated' } } },
      delete: { summary: 'Soft delete unit', responses: { '200': { description: 'Deleted' } } },
    },
    '/listings': {
      get: { summary: 'Search published listings', security: [], responses: { '200': { description: 'Paginated listings' } } },
      post: { summary: 'Create draft listing', responses: { '201': { description: 'Listing created' } } },
    },
    '/listings/saved/me': { get: { summary: 'List user saved listings', responses: { '200': { description: 'Saved listings' } } } },
    '/listings/{id}': {
      get: { summary: 'Get listing details', security: [], responses: { '200': { description: 'Listing details' } } },
      patch: { summary: 'Update listing', responses: { '200': { description: 'Listing updated' } } },
    },
    '/listings/{id}/publish': { post: { summary: 'Publish listing', responses: { '200': { description: 'Published' } } } },
    '/listings/{id}/unpublish': { post: { summary: 'Unpublish listing', responses: { '200': { description: 'Unpublished' } } } },
    '/listings/{id}/save': {
      post: { summary: 'Save listing bookmark', responses: { '201': { description: 'Saved' } } },
      delete: { summary: 'Remove listing bookmark', responses: { '200': { description: 'Removed' } } },
    },
    '/inquiries': {
      get: { summary: 'List inquiries', responses: { '200': { description: 'Inquiries' } } },
      post: { summary: 'Create inquiry', responses: { '201': { description: 'Inquiry created' } } },
    },
    '/inquiries/{id}': {
      get: { summary: 'Get inquiry details', responses: { '200': { description: 'Inquiry' } } },
      patch: { summary: 'Update inquiry status & notes', responses: { '200': { description: 'Updated' } } },
    },
    '/visits': {
      get: { summary: 'List site visits', responses: { '200': { description: 'Visits' } } },
      post: { summary: 'Request site visit', responses: { '201': { description: 'Visit requested' } } },
    },
    '/visits/{id}': { patch: { summary: 'Reschedule or update visit notes', responses: { '200': { description: 'Updated' } } } },
    '/visits/{id}/confirm': { post: { summary: 'Confirm site visit', responses: { '200': { description: 'Confirmed' } } } },
    '/visits/{id}/cancel': { post: { summary: 'Cancel site visit', responses: { '200': { description: 'Cancelled' } } } },
    '/applications': {
      get: { summary: 'List rental applications', responses: { '200': { description: 'Applications' } } },
      post: {
        summary: 'Submit rental application (duplicate-protected)',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/ApplicationInput' } } } },
        responses: { '201': { description: 'Submitted' }, '409': { description: 'Duplicate active application' } },
      },
    },
    '/applications/{id}': { get: { summary: 'Get application details', responses: { '200': { description: 'Application' } } } },
    '/applications/{id}/review': { post: { summary: 'Move application to UNDER_REVIEW', responses: { '200': { description: 'Under review' } } } },
    '/applications/{id}/approve': { post: { summary: 'Approve application (does not auto-activate lease)', responses: { '200': { description: 'Approved' } } } },
    '/applications/{id}/reject': { post: { summary: 'Reject application', responses: { '200': { description: 'Rejected' } } } },
    '/applications/{id}/withdraw': { post: { summary: 'Withdraw application', responses: { '200': { description: 'Withdrawn' } } } },
    '/leases': {
      get: { summary: 'List leases', responses: { '200': { description: 'Leases' } } },
      post: {
        summary: 'Create draft lease',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/LeaseInput' } } } },
        responses: { '201': { description: 'Lease drafted' } },
      },
    },
    '/leases/{id}': { get: { summary: 'Get lease details', responses: { '200': { description: 'Lease' } } } },
    '/leases/{id}/submit-approval': { post: { summary: 'Submit draft lease for approval', responses: { '200': { description: 'Pending approval' } } } },
    '/leases/{id}/send-signature': { post: { summary: 'Send lease for sandbox e-signature', responses: { '200': { description: 'Pending signature' } } } },
    '/leases/{id}/activate': { post: { summary: 'Activate signed lease (prevents overlapping active leases)', responses: { '200': { description: 'Activated' }, '409': { description: 'Overlap or concurrency conflict' } } } },
    '/leases/{id}/renew': { post: { summary: 'Renew lease', responses: { '201': { description: 'Renewed' } } } },
    '/leases/{id}/terminate': { post: { summary: 'Terminate lease', responses: { '200': { description: 'Terminated' } } } },
    '/rent/schedules': {
      get: { summary: 'List rent schedules', responses: { '200': { description: 'Rent schedules' } } },
      post: { summary: 'Generate rent schedules', responses: { '201': { description: 'Schedules created' } } },
    },
    '/rent/transactions': { get: { summary: 'List rent transactions', responses: { '200': { description: 'Transactions' } } } },
    '/rent/arrears': { get: { summary: 'List overdue rent arrears', responses: { '200': { description: 'Arrears' } } } },
    '/rent/scan-overdue': { post: { summary: 'Scan and mark overdue rent schedules and expired leases', responses: { '200': { description: 'Scan summary' } } } },
    '/deposits': {
      get: { summary: 'List security deposits', responses: { '200': { description: 'Deposits' } } },
      post: { summary: 'Record held deposit', responses: { '201': { description: 'Deposit recorded' } } },
    },
    '/deposits/{id}/refund': { post: { summary: 'Idempotent deposit refund/deduction settlement', responses: { '200': { description: 'Deposit settled' } } } },
    '/payments': {
      get: { summary: 'List payments', responses: { '200': { description: 'Payments' } } },
      post: {
        summary: 'Create sandbox payment (idempotent)',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/PaymentInput' } } } },
        responses: { '201': { description: 'Payment created' } },
      },
    },
    '/payments/{id}': { get: { summary: 'Get payment details', responses: { '200': { description: 'Payment' } } } },
    '/payments/webhooks/{provider}': { post: { summary: 'Payment webhook handler (HMAC verified & idempotent)', security: [], responses: { '200': { description: 'Processed' } } } },
    '/payments/{id}/refund': {
      post: {
        summary: 'Idempotent sandbox payment refund',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/RefundInput' } } } },
        responses: { '201': { description: 'Refund created' }, '200': { description: 'Deduplicated' } },
      },
    },
    '/maintenance': {
      get: { summary: 'List maintenance requests', responses: { '200': { description: 'Maintenance tickets' } } },
      post: { summary: 'Create maintenance request', responses: { '201': { description: 'Ticket created' } } },
    },
    '/maintenance/{id}': {
      get: { summary: 'Get maintenance request details', responses: { '200': { description: 'Ticket' } } },
      patch: { summary: 'Update maintenance ticket status/priority', responses: { '200': { description: 'Updated' } } },
    },
    '/maintenance/{id}/assign': { post: { summary: 'Assign maintenance ticket', responses: { '200': { description: 'Assigned' } } } },
    '/maintenance/{id}/complete': { post: { summary: 'Complete maintenance ticket', responses: { '200': { description: 'Completed' } } } },
    '/maintenance/{id}/expenses': { post: { summary: 'Record itemized maintenance vendor expense', responses: { '201': { description: 'Expense recorded' } } } },
    '/documents': {
      get: { summary: 'List authorized documents', responses: { '200': { description: 'Documents' } } },
      post: { summary: 'Upload private/shared document', responses: { '201': { description: 'Uploaded' } } },
    },
    '/documents/{id}': {
      get: { summary: 'Get document metadata (access controlled)', responses: { '200': { description: 'Metadata' }, '403': { description: 'Forbidden' } } },
      delete: { summary: 'Soft delete document', responses: { '200': { description: 'Deleted' } } },
    },
    '/documents/{id}/download': { get: { summary: 'Download document content (access controlled)', responses: { '200': { description: 'Binary file' }, '403': { description: 'Forbidden' } } } },
    '/notifications': { get: { summary: 'List user notifications', responses: { '200': { description: 'Notifications' } } } },
    '/notifications/{id}/read': { patch: { summary: 'Mark notification as read', responses: { '200': { description: 'Marked read' } } } },
    '/notifications/read-all': { patch: { summary: 'Mark all notifications as read', responses: { '200': { description: 'All read' } } } },
    '/analytics/dashboard': { get: { summary: 'Portfolio analytics dashboard', responses: { '200': { description: 'Analytics summary' } } } },
    '/analytics/occupancy': { get: { summary: 'Occupancy breakdown', responses: { '200': { description: 'Occupancy' } } } },
    '/analytics/rental-yield': { get: { summary: 'Gross and net rental yield', responses: { '200': { description: 'Yield' } } } },
    '/analytics/arrears': { get: { summary: 'Arrears analytics', responses: { '200': { description: 'Arrears' } } } },
    '/analytics/maintenance-cost': { get: { summary: 'Maintenance cost analytics', responses: { '200': { description: 'Maintenance cost' } } } },
    '/analytics/geospatial': { get: { summary: 'Geospatial property search', security: [], responses: { '200': { description: 'Nearby properties' } } } },
    '/audit/logs': { get: { summary: 'Audit logs (Admin)', responses: { '200': { description: 'Audit entries' } } } },
  },
};
