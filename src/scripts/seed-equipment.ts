/**
 * Seeds 20 approved sample equipment listings for one existing owner.
 *
 *   npm run seed:equipment -- --owner-email <owner@example.com>
 *
 * Safe to re-run: a record is skipped when the owner already has a listing with the same name.
 * Never deletes or updates existing documents. Refuses to run with NODE_ENV=production.
 *
 * Photos: Wikimedia Commons (credited in `credit`), re-hosted on imgbb because the client only loads i.ibb.co images.
 */
import { closeDB, connectDB } from "../config/db.js";
import { collections } from "../config/collections.js";
import { env } from "../config/env.js";
import type { Category, RentalType } from "../constants/equipment.js";
import { newEquipmentDoc, type NewEquipmentInput } from "../models/equipment.model.js";

type SeedRecord = Omit<NewEquipmentInput, "description" | "terms"> & {
  description: string;
  terms: string;
  credit: string;
};

const T = {
  daily:
    "Minimum rental is 1 day. A refundable security deposit is collected at handover. Return clean and on time; late returns are charged per extra day. Damage beyond normal wear is billed at repair cost.",
  weekly:
    "Minimum rental is 1 week. Valid NID and a refundable security deposit are required. Fuel and consumables are the renter's responsibility. Report any fault immediately; do not attempt repairs.",
  monthly:
    "Minimum rental is 1 month. Routine servicing is included every 250 hours. Operator must be trained; owner can provide one at extra cost. Equipment stays within the agreed district.",
} satisfies Record<RentalType, string>;

const rec = (
  category: Category,
  name: string,
  brand: string,
  model: string,
  location: string,
  rentalPrice: number,
  rentalType: RentalType,
  availableQuantity: number,
  condition: string,
  description: string,
  image: string,
  credit: string,
  terms: string = T[rentalType],
): SeedRecord => ({ category, name, brand, model, location, rentalPrice, rentalType, availableQuantity, condition, description, image, credit, terms });

const SEED_EQUIPMENT: SeedRecord[] = [
  // Construction
  rec("construction", "Kubota KX36-2 Mini Excavator", "Kubota", "KX36-2", "Gazipur, Dhaka", 160, "daily", 2, "New",
    "Compact 3.5-ton excavator with rubber tracks and a 1.6 m dig depth — ideal for foundations, drainage trenches and work inside tight urban plots. Comes with 300 mm and 600 mm buckets.",
    "https://i.ibb.co/tpj55J9s/seed-01.jpg", "Андрей Романенко, CC BY-SA 4.0"),
  rec("construction", "JCB 3CX Backhoe Loader", "JCB", "3CX", "Chattogram", 950, "weekly", 1, "Good",
    "The all-rounder for road, site and utility work: front loader plus a rear backhoe with extending dipper. Well maintained, serviced every 500 hours, with a full set of working lights.",
    "https://i.ibb.co/fYQCc65h/seed-02.jpg", "Andrey Butko, CC BY-SA 3.0"),
  rec("construction", "Hamm HD10 Tandem Road Roller", "Hamm", "HD10 VV", "Narayanganj", 140, "daily", 1, "Good",
    "1-meter double-drum vibratory roller for asphalt patching, footpaths and parking areas. Water sprinkler system keeps the drums clean; easy to transport on a small truck.",
    "https://i.ibb.co/svwnpj5g/seed-03.jpg", "Peulle, CC BY-SA 4.0"),
  rec("construction", "Toyota 2.5-Ton Forklift", "Toyota", "8FG25", "Chattogram", 95, "daily", 2, "Good",
    "LPG forklift with 2.5-ton capacity and 3 m lift height, suited to warehouses, ports and factory floors. Pneumatic tyres for indoor and yard use. Gas cylinder supplied full.",
    "https://i.ibb.co/VrvxLj4/seed-04.jpg", "Leon Brooks, public domain"),

  // Photography
  rec("photography", "Canon EOS R5 Mirrorless Camera", "Canon", "EOS R5", "Dhanmondi, Dhaka", 55, "daily", 3, "Like new",
    "45 MP full-frame mirrorless body with 8K video and in-body stabilisation. Kit includes RF 24-105mm f/4L lens, two batteries, charger and two 128 GB CFexpress cards.",
    "https://i.ibb.co/qFjrW18G/seed-05.jpg", "Harrison Jones, CC BY-SA 4.0"),
  rec("photography", "Sony FX3 Cinema Camera Kit", "Sony", "ILME-FX3", "Gulshan, Dhaka", 320, "weekly", 2, "Like new",
    "Full-frame cinema line camera for documentaries, music videos and commercials. Includes FE 24mm f/1.4 GM lens, XLR top handle, cage, three batteries and a 160 GB card.",
    "https://i.ibb.co/hFGy35N9/seed-06.jpg", "Henry Söderlund, CC BY 2.0"),
  rec("photography", "DJI Mavic 3 Drone", "DJI", "Mavic 3", "Sylhet", 70, "daily", 2, "Like new",
    "Hasselblad 4/3 camera drone with 46-minute flight time and omnidirectional obstacle sensing. Fly More kit: three batteries, charging hub and ND filter set. Renter must follow CAAB flying rules.",
    "https://i.ibb.co/tTTJm2VT/seed-07.jpg", "C.Stadler/Bwag, CC BY-SA 4.0"),
  rec("photography", "Godox V100 Speedlite Flash", "Godox", "V100", "Khulna", 12, "daily", 6, "Good",
    "Round-head 76 Ws speedlite with built-in 2.4 GHz X system, TTL and HSS. Swappable Li-ion battery lasts about 400 full-power flashes. Available for Canon, Nikon and Sony mounts.",
    "https://i.ibb.co/p6Bv48qK/seed-08.jpg", "TurnOnTheNight, CC BY-SA 4.0"),

  // Vehicles & Transportation
  rec("vehicles", "Toyota HiAce Microbus", "Toyota", "HiAce TRH201", "Uttara, Dhaka", 85, "daily", 2, "Like new",
    "12-seat air-conditioned microbus for corporate trips, weddings and airport transfers. Price covers the vehicle; driver available on request. Fuel and tolls are paid by the renter.",
    "https://i.ibb.co/3y68X23w/seed-09.jpg", "EurovisionNim, CC BY-SA 4.0"),
  rec("vehicles", "Tata Ace Mini Truck", "Tata", "Ace Gold", "Chattogram", 40, "daily", 3, "Good",
    "Small 750 kg payload pickup that fits narrow city lanes — perfect for house moves, shop deliveries and event equipment. Open cargo deck with tarpaulin cover.",
    "https://i.ibb.co/W4kLgZBt/seed-10.jpg", "Shadman Samee, CC BY-SA 2.0"),
  rec("vehicles", "Yamaha FZ16 Motorcycle", "Yamaha", "FZ16", "Cox's Bazar", 55, "weekly", 4, "Good",
    "153 cc street bike with a comfortable riding position and excellent fuel economy, great for exploring Marine Drive. Helmet and lock included. Valid driving licence required.",
    "https://i.ibb.co/qY4G529m/seed-11.jpg", "order_242, CC BY-SA 2.0"),

  // Agriculture
  rec("agriculture", "Mahindra 575 DI Tractor", "Mahindra", "575 DI XP Plus", "Rajshahi", 1100, "monthly", 2, "Good",
    "47 HP two-wheel-drive tractor for ploughing, puddling and haulage. Supplied with a cultivator and rotavator on request. Popular with seasonal Boro and Aman cultivation.",
    "https://i.ibb.co/PvfHzhyn/seed-12.jpg", "Clément Bardot, CC BY-SA 4.0"),
  rec("agriculture", "Kubota Rice Combine Harvester", "Kubota", "DC-70G", "Bogura", 1500, "weekly", 1, "Like new",
    "Harvests, threshes and cleans rice in one pass with a 2 m cutting width — about 1 acre per hour. Rubber tracks handle wet paddy fields. Operator included in the weekly rate.",
    "https://i.ibb.co/6Ryf3GCs/seed-13.jpg", "katorisi, CC BY 3.0"),
  rec("agriculture", "Two-Wheel Power Tiller", "Kubota", "RT140 DI", "Mymensingh", 90, "weekly", 3, "Good",
    "14 HP diesel walk-behind power tiller for land preparation in small and medium plots. Comes with rotary blades and a trailer hitch for carrying harvests.",
    "https://i.ibb.co/KxLZVy8R/seed-14.jpg", "சு.பத்மா, CC BY-SA 4.0"),

  // Electronics
  rec("electronics", "Honda EU3000is Inverter Generator", "Honda", "EU3000is", "Mirpur, Dhaka", 45, "daily", 3, "Like new",
    "3 kVA super-quiet inverter generator with clean power safe for laptops, cameras and medical devices. Runs up to 7 hours on a tank. Delivered with extension leads.",
    "https://i.ibb.co/5WfDJc9f/seed-15.jpg", "TaurusEmerald, CC BY-SA 4.0"),
  rec("electronics", "InFocus DLP Projector", "InFocus", "IN34", "Motijheel, Dhaka", 20, "daily", 4, "Good",
    "Bright, portable DLP projector for meetings, classrooms and seminars. Includes HDMI and VGA cables, remote and a 100-inch tripod screen.",
    "https://i.ibb.co/x8CFfhwS/seed-16.jpg", "Dave Pape, public domain"),
  rec("electronics", "Apple MacBook Pro 16\" (M1 Pro)", "Apple", "MacBook Pro 16 2021", "Banani, Dhaka", 140, "weekly", 3, "Like new",
    "16 GB RAM, 1 TB SSD laptop with a Liquid Retina XDR display — ready for video editing, design work and on-site presentations. Final Cut Pro and Office pre-installed.",
    "https://i.ibb.co/nMWDFFLk/seed-17.jpg", "Premeditated, CC BY-SA 4.0"),

  // Event
  rec("event", "Stage Lighting Package", "Chauvet DJ", "Intimidator Spot 360 bundle", "Tejgaon, Dhaka", 120, "daily", 2, "Like new",
    "Concert-style lighting for weddings, holud nights and corporate shows: 4 moving heads, 8 LED par cans, a haze machine and a DMX controller. Setup by our technician included.",
    "https://i.ibb.co/ZptpcQP0/seed-18.jpg", "James, CC BY-SA 2.0"),
  rec("event", "Marquee Event Tent (10 × 20 m)", "Losberger De Boer", "Flexi 10", "Sylhet", 450, "weekly", 1, "Good",
    "Aluminium-frame marquee covering 200 m² — seats about 150 guests banquet-style. Waterproof PVC roof and side walls. Price includes delivery, setup and dismantling within Sylhet city.",
    "https://i.ibb.co/svnQMysC/seed-19.jpg", "Stephen Craven, CC BY-SA 2.0"),
  rec("event", "TOA Public Address System", "TOA", "A-2240 + F-2000 set", "Barishal", 35, "daily", 5, "Good",
    "Reliable PA set for rallies, religious gatherings and outdoor announcements: 240 W mixer amplifier, four weatherproof speakers, two wireless microphones and stands.",
    "https://i.ibb.co/Y4H4stj1/seed-20.jpg", "Imageuploader2614, CC0"),
];

function ownerEmailArg(): string {
  const i = process.argv.indexOf("--owner-email");
  const email = i > -1 ? process.argv[i + 1]?.trim().toLowerCase() : undefined;
  if (!email) throw new Error("Usage: npm run seed:equipment -- --owner-email <owner email>");
  return email;
}

async function main() {
  if (env.nodeEnv === "production") throw new Error("Refusing to seed with NODE_ENV=production.");
  const missingImage = SEED_EQUIPMENT.filter((r) => !r.image.startsWith("https://i.ibb.co/"));
  if (missingImage.length) throw new Error(`${missingImage.length} records have no i.ibb.co image yet.`);

  const email = ownerEmailArg();
  const db = await connectDB();
  try {
    const owner = await collections.users().findOne({ email, role: "owner" });
    if (!owner) throw new Error(`No user with role "owner" and that email in "${db.databaseName}".`);
    const ownerId = owner._id.toHexString();

    const existing = new Set(
      (await collections.equipment().find({ ownerId, name: { $in: SEED_EQUIPMENT.map((r) => r.name) } }, { projection: { name: 1 } }).toArray()).map((d) => d.name),
    );
    const toInsert = SEED_EQUIPMENT.filter((r) => !existing.has(r.name));
    console.log(`DB "${db.databaseName}", owner "${owner.name}": ${existing.size} already present, ${toInsert.length} to insert.`);
    if (toInsert.length === 0) return;

    const base = Date.now();
    const docs = toInsert.map(({ credit: _credit, ...input }, i) => {
      const doc = newEquipmentDoc(input, { id: ownerId, name: owner.name, email: owner.email, image: owner.image ?? null });
      const at = new Date(base - (toInsert.length - i) * 60_000); // keep list order stable for "newest"
      return { ...doc, status: "approved" as const, createdAt: at, updatedAt: at };
    });
    const result = await collections.equipment().insertMany(docs);
    const total = await collections.equipment().countDocuments({ ownerId, name: { $in: SEED_EQUIPMENT.map((r) => r.name) } });
    console.log(`Inserted ${result.insertedCount}. Seed records now in DB for this owner: ${total}/${SEED_EQUIPMENT.length}.`);
  } finally {
    await closeDB();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
