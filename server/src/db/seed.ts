import path from 'path';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import { pool } from './pool.js';

const __filename = fileURLToPath(import.meta.url);

export const DEMO_PASSWORD = process.env.DEMO_PASSWORD || 'Demo@RuralCare1';

interface SeedUser {
  fullName: string;
  phone: string;
  email: string;
  role: 'patient' | 'doctor' | 'pharmacist' | 'rider' | 'admin';
  preferredLanguage: 'en' | 'hi' | 'te' | 'ta' | 'ml' | 'kn';
}

const DEMO_USERS: SeedUser[] = [
  {
    fullName: 'Lakshmi Devi (Demo)',
    phone: '+919000000001',
    email: 'patient@ruralcare.demo',
    role: 'patient',
    preferredLanguage: 'te'
  },
  {
    fullName: 'Ramesh Kumar (Demo)',
    phone: '+919000000002',
    email: 'patient2@ruralcare.demo',
    role: 'patient',
    preferredLanguage: 'hi'
  },
  {
    fullName: 'Dr. Ananya Rao (Demo)',
    phone: '+919000000011',
    email: 'doctor.a@ruralcare.demo',
    role: 'doctor',
    preferredLanguage: 'te'
  },
  {
    fullName: 'Dr. Vikram Singh (Demo)',
    phone: '+919000000012',
    email: 'doctor.b@ruralcare.demo',
    role: 'doctor',
    preferredLanguage: 'hi'
  },
  {
    fullName: 'Dr. Meera Nair (Demo)',
    phone: '+919000000013',
    email: 'doctor.c@ruralcare.demo',
    role: 'doctor',
    preferredLanguage: 'ml'
  },
  {
    fullName: 'Suresh Patel (Demo)',
    phone: '+919000000021',
    email: 'pharmacist@ruralcare.demo',
    role: 'pharmacist',
    preferredLanguage: 'en'
  },
  {
    fullName: 'Kiran Goud (Demo)',
    phone: '+919000000031',
    email: 'rider@ruralcare.demo',
    role: 'rider',
    preferredLanguage: 'te'
  },
  {
    fullName: 'Vikram Rider (Demo)',
    phone: '+919000000032',
    email: 'rider2@ruralcare.demo',
    role: 'rider',
    preferredLanguage: 'hi'
  },
  {
    fullName: 'Priya Sharma (Demo)',
    phone: '+919000000041',
    email: 'admin@ruralcare.demo',
    role: 'admin',
    preferredLanguage: 'en'
  }
];

export async function runSeed(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
    const userIdsByEmail = new Map<string, string>();

    for (const u of DEMO_USERS) {
      const res = await client.query<{ id: string }>(
        `INSERT INTO users (full_name, phone, email, password_hash, role, preferred_language, is_demo)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE)
         ON CONFLICT (email) DO UPDATE SET
           full_name = EXCLUDED.full_name,
           phone = EXCLUDED.phone,
           password_hash = EXCLUDED.password_hash,
           role = EXCLUDED.role,
           is_demo = TRUE
         RETURNING id`,
        [u.fullName, u.phone, u.email, passwordHash, u.role, u.preferredLanguage]
      );
      userIdsByEmail.set(u.email, res.rows[0].id);
    }

    const adminId = userIdsByEmail.get('admin@ruralcare.demo')!;
    const doctorProfiles = [
      {
        email: 'doctor.a@ruralcare.demo',
        specialty: 'General physician',
        languages: ['te', 'en'],
        regNo: 'DEMO-TSMC-40219',
        council: 'Telangana Demo Medical Council',
        status: 'VERIFIED',
        fee: 100
      },
      {
        email: 'doctor.b@ruralcare.demo',
        specialty: 'Child specialist',
        languages: ['hi', 'en'],
        regNo: 'DEMO-MCI-51824',
        council: 'National Demo Medical Commission',
        status: 'VERIFIED',
        fee: 150
      },
      {
        email: 'doctor.c@ruralcare.demo',
        specialty: 'Women & maternal care',
        languages: ['ml', 'ta', 'en'],
        regNo: 'DEMO-KMC-60931',
        council: 'Kerala Demo Medical Council',
        status: 'PENDING',
        fee: 120
      }
    ];

    for (const doc of doctorProfiles) {
      const docUserId = userIdsByEmail.get(doc.email)!;
      await client.query(
        `INSERT INTO doctor_profiles (
           user_id, specialty, languages, registration_number, registration_council,
           verification_status, verified_by, verified_at, consultation_fee_inr
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (user_id) DO NOTHING`,
        [
          docUserId,
          doc.specialty,
          doc.languages,
          doc.regNo,
          doc.council,
          doc.status,
          doc.status === 'VERIFIED' ? adminId : null,
          doc.status === 'VERIFIED' ? new Date() : null,
          doc.fee
        ]
      );
    }

    // Family profiles for Lakshmi Devi (Demo)
    const lakshmiId = userIdsByEmail.get('patient@ruralcare.demo')!;
    const existingLakshmiFamily = await client.query(
      'SELECT COUNT(*)::int AS cnt FROM family_members WHERE account_user_id = $1',
      [lakshmiId]
    );
    if (existingLakshmiFamily.rows[0].cnt === 0) {
      await client.query(
        `INSERT INTO family_members (account_user_id, full_name, relation, age_years, sex, preferred_language, allergies_notes)
         VALUES
           ($1, 'Lakshmi Devi (Demo)', 'self', 34, 'female', 'te', 'None reported'),
           ($1, 'Aarav (Demo)', 'child', 7, 'male', 'te', 'Mild dust sensitivity'),
           ($1, 'Venkataiah (Demo)', 'parent', 66, 'male', 'te', 'Penicillin allergy (Demo note)')`,
        [lakshmiId]
      );
    }

    // Family self profile for Ramesh Kumar (Demo)
    const rameshId = userIdsByEmail.get('patient2@ruralcare.demo')!;
    const existingRameshFamily = await client.query(
      'SELECT COUNT(*)::int AS cnt FROM family_members WHERE account_user_id = $1',
      [rameshId]
    );
    if (existingRameshFamily.rows[0].cnt === 0) {
      await client.query(
        `INSERT INTO family_members (account_user_id, full_name, relation, age_years, sex, preferred_language, allergies_notes)
         VALUES ($1, 'Ramesh Kumar (Demo)', 'self', 41, 'male', 'hi', NULL)`,
        [rameshId]
      );
    }

    // Seed Demo Medicine Formulary (OTC, Rx Schedule H, exact generic substitutes, and blocked controlled classes)
    const existingMeds = await client.query('SELECT COUNT(*)::int AS cnt FROM medicines');
    if (existingMeds.rows[0].cnt === 0) {
      await client.query(
        `INSERT INTO medicines (
           brand_name, salt_composition, strength, dosage_form,
           is_generic, requires_prescription, schedule_class, price_inr, stock_qty
         ) VALUES
           ('Paracare 500 (Demo)', 'Paracetamol', '500 mg', 'tablet', FALSE, FALSE, 'OTC', 28.00, 120),
           ('Paracetamol Generic 500 (Demo)', 'Paracetamol', '500 mg', 'tablet', TRUE, FALSE, 'OTC', 14.00, 200),
           ('Jeevan ORS Packet (Demo)', 'Oral Rehydration Salts', '20.5 g', 'powder', TRUE, FALSE, 'OTC', 22.00, 150),
           ('Amoxirural 500 (Demo)', 'Amoxicillin', '500 mg', 'capsule', FALSE, TRUE, 'H', 95.00, 80),
           ('Amoxicillin Generic 500 (Demo)', 'Amoxicillin', '500 mg', 'capsule', TRUE, TRUE, 'H', 52.00, 140),
           ('Glucorural 500 (Demo)', 'Metformin', '500 mg', 'tablet', FALSE, TRUE, 'H', 64.00, 90),
           ('Metformin Generic 500 (Demo)', 'Metformin', '500 mg', 'tablet', TRUE, TRUE, 'H', 30.00, 160),
           ('AzithroRural 500 (Demo)', 'Azithromycin', '500 mg', 'tablet', FALSE, TRUE, 'H1', 110.00, 60),
           ('Ketarural Controlled (Demo)', 'Ketamine', '50 mg/ml', 'injection', FALSE, TRUE, 'X', 0.00, 0),
           ('Morphirural Controlled (Demo)', 'Morphine Sulfate', '10 mg', 'tablet', FALSE, TRUE, 'NARCOTIC', 0.00, 0),
           ('AlpraxRural Controlled (Demo)', 'Alprazolam', '0.5 mg', 'tablet', FALSE, TRUE, 'PSYCHOTROPIC', 0.00, 0)`
      );
    } else {
      // Keep non-controlled Demo formulary stocked cleanly across repeated test/demo runs
      await client.query(
        `UPDATE medicines
         SET stock_qty = 120
         WHERE is_active = TRUE
           AND is_blocked_controlled = FALSE
           AND brand_name LIKE '%(Demo)'
           AND brand_name NOT LIKE 'TestTemp%'
           AND stock_qty < 50`
      );
    }

    await client.query('COMMIT');
    console.log('Seed completed cleanly (all Demo data).');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectRun) {
  runSeed()
    .then(async () => {
      await pool.end();
    })
    .catch(async (err) => {
      console.error('Seed failed:', err);
      await pool.end();
      process.exit(1);
    });
}
