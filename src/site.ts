/**
 * Everything about you that is not a project lives here.
 */

export type NetId = 'websites' | 'projects' | 'clubs' | 'photos' | 'contact';

export interface ContactLink {
  label: string;
  /** What is shown, e.g. the handle or address. */
  value: string;
  url: string;
  /** Adds a push button beside the cell that copies `value`. For an address people paste elsewhere. */
  copy?: boolean;
}

export interface SkillGroup {
  /** What the group is, e.g. "Languages". */
  label: string;
  skills: string[];
}

export interface CourseGroup {
  label: string;
  courses: { code: string; title: string; photo?: string; photoAlt?: string; photoCaption?: string }[];
}

export interface Credential {
  /** The certification or honour, as it is officially called. */
  name: string;
  /** Who awarded it. */
  issuer?: string;
  /** e.g. "Spring 2026". Leave out if it has no date worth showing. */
  when?: string;
  kind: 'certification' | 'honor';
  /** A scan of the certificate: a file name in src/assets/honors/. Shown as a thumbnail that opens full size. */
  image?: string;
  imageAlt?: string;
}

export const site = {
  name: 'Axel Garcia',
  /** Short form etched on the chip and used as the logo. */
  initials: 'AG',
  /** One plain sentence: what you do. */
  tagline: 'Computer engineering student at Texas A&M. I build software, firmware, and the hardware it runs on.',
  /** Two or three sentences for the hero. Say what you make and what you are looking for. */
  intro:
    'I led development on a multiplayer game with a community of more than 1,000, built the typing trainer at typeverbatim.com, and write firmware for robots and an incubator. I am looking for a summer 2027 internship in software, firmware, or embedded systems.',
  /** Shown as the chip marking, like a part number. Keep it short. */
  role: "CPEN TAMU '29",
  location: 'College Station, TX',
  /** Put a PDF in /public and set this to '/resume.pdf' to show the résumé button. */
  resumeUrl: '',
  /** Where this site's source lives. Linked in the footer small print. Leave empty to hide the link. */
  repoUrl: 'https://github.com/itsoporo/portfolio',
  contact: [
    { label: 'Email', value: 'axelgarcia38@tamu.edu', url: 'mailto:axelgarcia38@tamu.edu', copy: true },
    { label: 'LinkedIn', value: 'axel-garcia-07b842352', url: 'https://www.linkedin.com/in/axel-garcia-07b842352/' },
    { label: 'GitHub', value: 'itsoporo', url: 'https://github.com/itsoporo' },
  ] satisfies ContactLink[],
} as const;

/**
 * The About section, under the hero.
 * The portrait is src/assets/portrait.jpg. To change it, replace that file
 * (any size, roughly square, face near the middle).
 */
export const about = {
  /** A few short paragraphs in your own voice. */
  paragraphs: [
    'I am a sophomore studying computer engineering at Texas A&M, and I like working where software meets something physical: firmware on an ESP32, a robot I drew in CAD and printed, a board I soldered myself.',
    'On the software side I have shipped things real people use. I was lead developer on Bitazai Online, a multiplayer game with a community of more than 1,000, and I built Verbatim, a typing trainer that lives at typeverbatim.com. This semester I am also a peer teacher for ENGR 102, helping 97 first-year engineers learn Python.',
    'Away from the keyboard I choreograph and dance with Freestyle Underground Street Dancers, skate, and 3D print things I need.',
  ],
  /** Short facts shown beside the text. */
  facts: [
    { label: 'School', value: 'Texas A&M University' },
    { label: 'Degree', value: 'B.S. Computer Engineering, May 2029' },
    { label: 'GPA', value: "3.8 / 4.0, Dean's Honor Roll" },
    { label: 'Speaks', value: 'English and Spanish' },
    { label: 'Based in', value: 'College Station, TX' },
  ],
  skills: [
    {
      label: 'Languages',
      skills: ['C / C++ (C++23)', 'Python', 'Java', 'TypeScript', 'JavaScript', 'Verilog', 'Lua', 'C#', 'HTML / CSS', 'x86 assembly'],
    },
    {
      label: 'Frameworks and platforms',
      skills: [
        'ROS 2',
        'React',
        'Next.js',
        'Node.js',
        'Vite',
        'Tailwind CSS',
        'Hono',
        'Electron',
        'Cloudflare Workers',
        'Neon (Postgres)',
        'Stripe',
        'Linux (Mint, Ubuntu)',
      ],
    },
    {
      label: 'Developer tools',
      skills: ['Git', 'Docker', 'VS Code', 'Vim / Neovim', 'GDB', 'Binary Ninja', 'Eclipse'],
    },
    {
      label: 'Hardware and CAD',
      skills: [
        'FPGA (Digilent Zybo)',
        'ESP32',
        'Raspberry Pi',
        'SolidWorks',
        'Fusion 360',
        'Revit',
        'Bambu Studio',
        'Oscilloscopes',
        'Multimeters',
        'Soldering',
      ],
    },
  ] satisfies SkillGroup[],
  /** Relevant coursework: what is done, and what is planned. Titles are from the Texas A&M catalog. */
  coursework: [
    {
      label: 'Taken',
      courses: [
        { code: 'CSCE 221', title: 'Data Structures and Algorithms' },
        {
          code: 'ECEN 248',
          title: 'Introduction to Digital Systems Design',
          photo: 'ecen-248-lab.jpg',
          photoAlt:
            'A Digilent Zybo FPGA board on a lab bench, powered and connected by USB and Ethernet cables to a laptop that shows Verilog code, next to a box of jumper wires and headers.',
          photoCaption: 'ECEN 248 lab: Verilog running on a Digilent Zybo FPGA board.',
        },
        { code: 'PHYS 207', title: 'Electricity and Magnetism for Engineering and Science' },
        { code: 'PHYS 217', title: 'Experimental Physics Lab III, Electricity and Magnetism' },
      ],
    },
    {
      label: 'Planned',
      courses: [
        { code: 'ECEN 214', title: 'Electrical Circuit Theory' },
        { code: 'ECEN 350', title: 'Computer Architecture and Design' },
        { code: 'CSCE 313', title: 'Introduction to Computer Systems' },
      ],
    },
  ] satisfies CourseGroup[],
  /** Certifications and honours, in the order they are shown. Only ones you hold. */
  credentials: [
    { name: 'Certified SolidWorks Associate (CSWA)', issuer: 'Dassault Systèmes', kind: 'certification' },
    { name: 'Autodesk Certified User: Fusion 360', issuer: 'Autodesk', kind: 'certification' },
    { name: 'Autodesk Certified User: Revit', issuer: 'Autodesk', kind: 'certification' },
    { name: 'Accounting Foundations Certification', kind: 'certification' },
    {
      name: "Dean's Honor Roll",
      issuer: 'Texas A&M College of Engineering',
      when: 'Spring 2026',
      kind: 'honor',
      image: 'deans-honor-roll-spring-2026.png',
      imageAlt:
        "The Dean's Honor Roll certificate from the College of Engineering at Texas A&M University, recognizing Axel Garcia for outstanding academic achievement in the Spring 2026 semester.",
    },
    {
      name: 'Most Improved Award',
      issuer: 'Freestyle Underground Street Dancers',
      when: 'May 2026',
      kind: 'honor',
      image: 'fusd-most-improved-2026.jpg',
      imageAlt: 'Axel holding the Most Improved Award certificate from Freestyle Underground Street Dancers, next to a fellow member.',
    },
  ] satisfies Credential[],
} as const;

/**
 * The five nets on the board. Each one is a section of the page, a nav link,
 * and a trace that runs from the main chip to that section. Order matters:
 * it is the order of the nav and of the sections down the page.
 */
export const nets: { id: NetId; label: string; short?: string; designator: string; blurb: string }[] = [
  {
    id: 'websites',
    label: 'Websites',
    designator: 'U',
    blurb: 'Sites and web apps I designed, built, and shipped.',
  },
  {
    id: 'projects',
    label: 'Projects',
    designator: 'M',
    blurb: 'Hardware, games, and competitions, newest first.',
  },
  {
    id: 'clubs',
    label: 'Work and clubs',
    /** Used in the nav where the full label does not fit. */
    short: 'Work',
    designator: 'J',
    blurb: 'Jobs, clubs, and volunteering, newest first.',
  },
  {
    id: 'photos',
    label: 'Photos',
    designator: 'D',
    blurb: 'Moments and clips from hackathons, dance floors, and events.',
  },
  {
    id: 'contact',
    label: 'Contact',
    designator: 'B',
    blurb: 'The fastest ways to reach me.',
  },
];
