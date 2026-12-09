export const PORTALS = {
  CITIZEN: {
    label: "নাগরিক",
    icon: "01",
    description: "নাগরিক সহায়তা, রিপোর্ট ও অ্যাম্বুলেন্স SOS",
  },
  POLICE: {
    label: "ট্রাফিক পুলিশ",
    icon: "02",
    description: "রিপোর্ট যাচাই, জরিমানা ও জরুরি সমন্বয়",
  },
  DRIVER: {
    label: "বাস চালক",
    icon: "03",
    description: "চালক প্রশিক্ষণ, চেকলিস্ট ও নিরাপত্তা",
  },
  AMBULANCE: {
    label: "অ্যাম্বুলেন্স",
    icon: "04",
    description: "জরুরি ডিসপ্যাচ, রুট ও রোগী পরিবহন",
  },
};

export const ISSUE_TYPES = [
  ["OVERCROWDING", "অতিরিক্ত যাত্রী"],
  ["FEMALE_SEAT_VIOLATION", "নারী আসন সংক্রান্ত সমস্যা"],
  ["FARE_BARGAINING", "ভাড়া নিয়ে সমস্যা"],
  ["RASH_DRIVING", "বেপরোয়া গাড়ি চালানো"],
  ["RECKLESS_OVERTAKING", "বিপজ্জনক ওভারটেকিং"],
  ["HARASSMENT", "যাত্রী হয়রানি"],
];

export const EMERGENCY_TYPES = [
  ["AMBULANCE", "জরুরি অ্যাম্বুলেন্স প্রয়োজন"],
  ["ROAD_ACCIDENT", "সড়ক দুর্ঘটনা (Road Accident)"],
  ["MEDICAL", "তাৎক্ষণিক চিকিৎসা জরুরি"],
  ["SAFETY_SOS", "নিরাপত্তা SOS"],
];

export const DHAKA_SPOTS = [
  { label: "শাহবাগ মোড়", lat: 23.7389, lon: 90.3958 },
  { label: "ফার্মগেট", lat: 23.7561, lon: 90.3872 },
  { label: "মিরপুর ১", lat: 23.7956, lon: 90.3537 },
  { label: "মতিঝিল শাপলা চত্বর", lat: 23.7330, lon: 90.4172 },
  { label: "উত্তরা হাউজ বিল্ডিং", lat: 23.8759, lon: 90.3795 },
];
