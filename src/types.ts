export interface PlanFormData {
  city: string;
  occasion: string;
  experienceType: string;
  vibes: string[];
  budget: string;
  dayTime: string;
  /** Calendar date text built from the user's device clock when the plan was made. */
  whenResolved?: string;
  dietary: string;
  avoid: string;
  whoIsThisFor: string;
  /** 'full_experience' = multi-stop outing. Missing = Date Night. */
  mode?: 'date_night' | 'full_experience';
  /** Full Experience only: how many stops were asked for (3 to 6). */
  stopCount?: number;
}

export interface TimelineStop {
  time: string;
  venueName: string;
  venueType: string;
  address: string;
  whyHere: string;
  mustOrder: string;
  pricePerPerson: string;
  bookingTip: string;
  /** Numeric price per person in USD. Present on newer plans only (schemaVersion 2). */
  priceLow?: number;
  priceHigh?: number;
  /** Full Experience only. Stable id used to replace this stop. */
  id?: string;
  category?: string;
  /** Minutes spent at the venue. */
  durationMin?: number;
  /** Minutes of travel from the previous stop (an estimate; 0 for the first stop). */
  travelMin?: number;
}

export interface DatePlan {
  title: string;
  vibeSummary: string;
  neighborhood: {
    name: string;
    whyThisNeighborhood: string;
  };
  timeline: TimelineStop[];
  backupOption: {
    venueName: string;
    venueType: string;
    address: string;
    whyItWorks: string;
  };
  dateTips: string[];
  totalCostEstimate: string;
  dressCode?: string;
  /** 1 or missing = text prices only. 2 = every stop also carries priceLow/priceHigh. */
  schemaVersion?: number;
  /** 'full_experience' = multi-stop outing. Missing = Date Night. */
  mode?: 'date_night' | 'full_experience';
  /** Full Experience only. Issued by the server; needed to replace stops. */
  planId?: string;
}

export interface SavedPlan {
  id: string;
  title: string;
  city: string;
  occasion: string;
  dateSaved: string;
  plan: DatePlan;
  formData: PlanFormData;
}
