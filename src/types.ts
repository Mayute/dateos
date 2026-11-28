export interface PlanFormData {
  city: string;
  occasion: string;
  experienceType: string;
  vibes: string[];
  budget: string;
  dayTime: string;
  dietary: string;
  avoid: string;
  whoIsThisFor: string;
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
