export interface TicketAuthorMetadata {
  id?: string;
  name?: string;
  email?: string;
  phone?: string;
}

export interface TicketPaymentPackage {
  packageId: number;
  quantity: number;
  credits: number;
  unitPrice: number;
  totalPrice: number;
}

export type MbwayPaymentStatus = 'pending' | 'confirmed' | 'not_received';

export interface TicketMetadata {
  contactType?: string;
  paymentMethod?: string;
  workflowType?: string;
  requestedAt?: string;
  amount?: number;
  credits?: number;
  phone?: string;
  email?: string;
  name?: string;
  author?: TicketAuthorMetadata;
  creditPackages?: TicketPaymentPackage[];
  storyId?: string;
  printRequestId?: string;
  printOwner?: string;
  legacyPrintDispatch?: {
    reservationId: string;
    fingerprint: string;
    status: 'dispatching' | 'sent' | 'uncertain';
    updatedAt: string;
  };
  proofOnly?: { revision: string; requestedBy: string };
  adminPrintOrder?: boolean;
  orderKind?: 'staff_proof' | 'admin_order';
  bookFormat?: 'premium_square' | 'standard_a5';
  requestedBy?: string;
  shippingAddress?: Record<string, unknown>;
  printFormat?: string;
  numberOfCopies?: number;
  enrichedUser?: {
    userId: string;
    email: string;
    displayName: string;
  } | null;
  enrichedStory?: {
    storyId: string;
    title: string;
  } | null;
  enrichedAddress?: {
    addressId: string;
    line1: string;
    line2?: string;
    city: string;
    stateRegion?: string;
    postalCode?: string;
    country: string;
    phone?: string;
  } | null;
  mbwayPayment?: {
    status: MbwayPaymentStatus;
    requestedAt?: string;
    updatedAt?: string;
    updatedBy?: string;
    paymentOrderId?: string;
  };
  analytics?: {
    client_id?: string;
    session_id?: string;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}
