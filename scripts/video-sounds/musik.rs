//! Musik dan efek suara buatan CanCut sendiri: disusun oleh kode ini, jadi bebas dipakai.
use crate::model::SAMPLE_RATE;
use std::f32::consts::TAU;

type Stereo = [f32; 2];
const SR: f32 = SAMPLE_RATE as f32;

/// Pengacak kecil yang hasilnya selalu sama untuk benih yang sama.
struct Dice(u32);
impl Dice {
    fn next(&mut self) -> f32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        self.0 as f32 / u32::MAX as f32
    }
    fn noise(&mut self) -> f32 {
        self.next() * 2.0 - 1.0
    }
    fn pick(&mut self, n: usize) -> usize {
        ((self.next() * n as f32) as usize).min(n - 1)
    }
}
fn hz(note: f32) -> f32 {
    440.0 * 2f32.powf((note - 69.0) / 12.0)
}

// ---------- Musik ----------

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Mood {
    Lofi,
    Pop,
    Edm,
    Cinema,
    Calm,
    HipHop,
    Happy,
    Retro,
    Sad,
    Tense,
    Acoustic,
    Party,
}
impl Mood {
    pub const ALL: [Mood; 12] = [Mood::Lofi, Mood::Pop, Mood::Edm, Mood::Cinema, Mood::Calm, Mood::HipHop, Mood::Happy, Mood::Retro, Mood::Sad, Mood::Tense, Mood::Acoustic, Mood::Party];
    pub fn label(self) -> &'static str {
        match self {
            Mood::Lofi => "Lo-Fi",
            Mood::Pop => "Pop",
            Mood::Edm => "EDM",
            Mood::Cinema => "Sinematik",
            Mood::Calm => "Tenang",
            Mood::HipHop => "Hip-hop",
            Mood::Happy => "Ceria",
            Mood::Retro => "Retro",
            Mood::Sad => "Sendu",
            Mood::Tense => "Tegang",
            Mood::Acoustic => "Akustik",
            Mood::Party => "Pesta",
        }
    }
    fn names(self) -> [&'static str; 6] {
        match self {
            Mood::Lofi => ["Hujan Sore", "Kopi Kedua", "Kamar Loteng", "Lampu Meja", "Bus Malam", "Catatan Lama"],
            Mood::Pop => ["Langkah Ringan", "Kota Pagi", "Balon Merah", "Senyum Pertama", "Akhir Pekan", "Jendela Terbuka"],
            Mood::Edm => ["Lompat Bareng", "Cahaya Biru", "Naik Lagi", "Nadi Listrik", "Garis Neon", "Puncak Malam"],
            Mood::Cinema => ["Gerbang Kabut", "Langit Terbelah", "Perjalanan Jauh", "Benteng Tua", "Sayap Raksasa", "Fajar Pertama"],
            Mood::Calm => ["Napas Pelan", "Danau Diam", "Daun Jatuh", "Embun", "Langit Kapas", "Pasir Halus"],
            Mood::HipHop => ["Trotoar", "Topi Miring", "Gang Sempit", "Bas Tebal", "Grafiti", "Ritme Jalan"],
            Mood::Happy => ["Loncat Tali", "Es Krim", "Sepeda Baru", "Piknik", "Peluit", "Hari Libur"],
            Mood::Retro => ["Dingdong", "Kaset Biru", "Piksel", "Layar Tabung", "Skor Tinggi", "Sepatu Roda"],
            Mood::Sad => ["Surat Terakhir", "Stasiun Sepi", "Hujan di Kaca", "Kursi Kosong", "Foto Pudar", "Pulang Sendiri"],
            Mood::Tense => ["Hitung Mundur", "Bayangan", "Lorong Gelap", "Jejak Kaki", "Pintu Terkunci", "Detik Akhir"],
            Mood::Acoustic => ["Teras Rumah", "Api Unggun", "Jalan Desa", "Sawah", "Angin Bukit", "Tikar Pandan"],
            Mood::Party => ["Lampu Kerlip", "Semua Menari", "Tepuk Tangan", "Malam Panjang", "Lantai Bergetar", "Sorak"],
        }
    }
    /// Tempo, nada dasar, dan apakah minor.
    fn base(self) -> (f32, i32, bool) {
        match self {
            Mood::Lofi => (78.0, 57, true),
            Mood::Pop => (108.0, 60, false),
            Mood::Edm => (126.0, 57, true),
            Mood::Cinema => (84.0, 50, true),
            Mood::Calm => (66.0, 55, false),
            Mood::HipHop => (90.0, 52, true),
            Mood::Happy => (122.0, 62, false),
            Mood::Retro => (132.0, 57, true),
            Mood::Sad => (70.0, 57, true),
            Mood::Tense => (104.0, 50, true),
            Mood::Acoustic => (96.0, 55, false),
            Mood::Party => (124.0, 60, true),
        }
    }
}

/// Satu lagu dari pustaka: suasana dan nomornya.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Song {
    pub mood: Mood,
    pub n: usize,
}
impl Song {
    pub fn all() -> Vec<Song> {
        Mood::ALL.into_iter().flat_map(|mood| (0..6).map(move |n| Song { mood, n })).collect()
    }
    pub fn name(self) -> &'static str {
        self.mood.names()[self.n]
    }
    pub fn id(self) -> String {
        format!("musik-{:?}-{}", self.mood, self.n).to_lowercase()
    }
    pub fn bpm(self) -> f32 {
        self.mood.base().0 + [0.0, 4.0, -4.0, 7.0, -6.0, 2.0][self.n]
    }
    fn root(self) -> i32 {
        self.mood.base().1 + [0, 3, -2, 5, -4, 2][self.n]
    }
    /// Lama lagu dalam detik.
    pub fn seconds(self) -> f32 {
        bars(self) as f32 * 240.0 / self.bpm() + 2.0
    }
    pub fn render(self) -> Vec<Stereo> {
        compose(self, bars(self), true)
    }
}
/// Kira-kira satu menit.
fn bars(s: Song) -> usize {
    ((60.0 * s.bpm() / 240.0) / 8.0).round().max(2.0) as usize * 8
}

/// Rangkaian akor: nada dasar relatif dan apakah minor.
fn progression(minor: bool, n: usize) -> [(i32, bool); 4] {
    if minor {
        [[(0, true), (8, false), (3, false), (10, false)], [(0, true), (5, true), (8, false), (7, true)], [(0, true), (10, false), (8, false), (10, false)], [(0, true), (3, false), (10, false), (5, true)], [(8, false), (10, false), (0, true), (0, true)], [(0, true), (7, true), (8, false), (5, true)]][n % 6]
    } else {
        [[(0, false), (7, false), (9, true), (5, false)], [(0, false), (9, true), (5, false), (7, false)], [(0, false), (5, false), (9, true), (7, false)], [(9, true), (5, false), (0, false), (7, false)], [(0, false), (4, true), (5, false), (7, false)], [(5, false), (7, false), (0, false), (9, true)]][n % 6]
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Tone {
    Piano,
    Pad,
    Pluck,
    Bell,
    Saw,
    Square,
    Bass,
    Sub,
    Strings,
    Guitar,
}

/// Tambah satu nada ke `o`.
#[allow(clippy::too_many_arguments)]
fn note(o: &mut [Stereo], at: f32, dur: f32, key: f32, vol: f32, pan: f32, tone: Tone) {
    let f = hz(key);
    let (rise, fall, hold) = match tone {
        Tone::Piano => (0.004, 0.9, false),
        Tone::Pad => (0.35, 0.8, true),
        Tone::Strings => (0.16, 0.4, true),
        Tone::Pluck => (0.003, 0.28, false),
        Tone::Guitar => (0.003, 0.7, false),
        Tone::Bell => (0.002, 1.3, false),
        Tone::Saw | Tone::Square => (0.006, 0.08, true),
        Tone::Bass => (0.006, 0.1, true),
        Tone::Sub => (0.01, 0.15, true),
    };
    let from = (at * SR) as usize;
    let n = ((if hold { dur + fall } else { fall * 3.2f32.max(1.0) }) * SR) as usize;
    let (l, r) = ((1.0 - pan).min(1.0) * vol, (1.0 + pan).min(1.0) * vol);
    let partial: &[(f32, f32)] = match tone {
        Tone::Piano => &[(1.0, 1.0), (2.0, 0.42), (3.0, 0.2), (4.01, 0.12), (5.02, 0.06)],
        Tone::Pad => &[(1.0, 0.7), (1.004, 0.7), (2.0, 0.25), (3.0, 0.1)],
        Tone::Strings => &[(1.0, 0.6), (1.005, 0.5), (2.0, 0.42), (3.0, 0.26), (4.0, 0.16), (5.0, 0.1)],
        Tone::Pluck => &[(1.0, 0.9), (2.0, 0.5), (3.0, 0.3), (4.0, 0.2)],
        Tone::Guitar => &[(1.0, 0.8), (2.0, 0.6), (3.0, 0.4), (4.0, 0.25), (5.0, 0.18), (6.0, 0.1)],
        Tone::Bell => &[(1.0, 0.8), (2.76, 0.35), (5.4, 0.16)],
        Tone::Saw => &[(1.0, 0.5), (1.006, 0.4), (2.0, 0.36), (3.0, 0.24), (4.0, 0.17), (5.0, 0.13), (6.0, 0.1), (7.0, 0.08)],
        Tone::Square => &[(1.0, 0.7), (3.0, 0.23), (5.0, 0.14), (7.0, 0.1)],
        Tone::Bass => &[(1.0, 0.95), (2.0, 0.35), (3.0, 0.15)],
        Tone::Sub => &[(1.0, 1.0), (2.0, 0.08)],
    };
    // Osilator berputar jauh lebih ringan daripada menghitung sinus tiap sampel.
    for (i, (m, a)) in partial.iter().enumerate() {
        let w = TAU * f * m / SR;
        if w > 2.6 {
            continue;
        }
        let (sn, cs) = w.sin_cos();
        let (mut x, mut y) = ((i as f32 * 1.7).cos(), (i as f32 * 1.7).sin());
        let speed = if hold { 0.0 } else { (1.0 + 0.55 * i as f32) / fall };
        for k in 0..n {
            let Some(s) = o.get_mut(from + k) else { break };
            let t = k as f32 / SR;
            let mut e = (t / rise).min(1.0);
            if hold {
                e *= 1.0 - ((t - dur) / fall).clamp(0.0, 1.0);
            } else {
                e *= (-t * speed).exp();
            }
            let v = y * a * e;
            s[0] += v * l;
            s[1] += v * r;
            (x, y) = (x * cs - y * sn, x * sn + y * cs);
        }
    }
}

fn kick(o: &mut [Stereo], at: f32, vol: f32) {
    let from = (at * SR) as usize;
    let mut p = 0f32;
    for k in 0..(0.32 * SR) as usize {
        let Some(s) = o.get_mut(from + k) else { break };
        let t = k as f32 / SR;
        p += TAU * (45.0 + 130.0 * (-t * 32.0).exp()) / SR;
        let v = (p.sin() * (-t * 11.0).exp() + (1.0 - t * 300.0).max(0.0) * 0.3) * vol;
        *s = s.map(|x| x + v);
    }
}
/// Derau berwarna: senar, tepuk, dan simbal.
fn hiss(o: &mut [Stereo], at: f32, len: f32, low: f32, high: f32, vol: f32, d: &mut Dice) {
    let from = (at * SR) as usize;
    let (a, b) = (1.0 - (-TAU * high / SR).exp(), 1.0 - (-TAU * low / SR).exp());
    let (mut l1, mut l2) = (0f32, 0f32);
    for k in 0..(len * 4.0 * SR) as usize {
        let Some(s) = o.get_mut(from + k) else { break };
        let t = k as f32 / SR;
        l1 += (d.noise() - l1) * a;
        l2 += (l1 - l2) * b;
        let v = (l1 - l2) * (-t / len).exp() * vol;
        *s = s.map(|x| x + v);
    }
}
fn snare(o: &mut [Stereo], at: f32, vol: f32, d: &mut Dice) {
    hiss(o, at, 0.06, 900.0, 9000.0, vol * 1.3, d);
    let from = (at * SR) as usize;
    for k in 0..(0.12 * SR) as usize {
        let Some(s) = o.get_mut(from + k) else { break };
        let t = k as f32 / SR;
        let v = (TAU * 190.0 * t).sin() * (-t * 28.0).exp() * vol * 0.6;
        *s = s.map(|x| x + v);
    }
}

fn compose(s: Song, bars: usize, tune: bool) -> Vec<Stereo> {
    let (m, minor) = (s.mood, s.mood.base().2);
    let beat = 60.0 / s.bpm();
    let bar = beat * 4.0;
    let mut o = vec![[0f32; 2]; ((bars as f32 * bar + 2.0) * SR) as usize];
    let mut drums = vec![[0f32; 2]; o.len()];
    let mut d = Dice(0x9E37_79B9 ^ ((m as u32 + 1) * 7919 + s.n as u32 * 104_729));
    let chords = progression(minor, s.n + m as usize);
    let root = s.root();
    let swing = if matches!(m, Mood::Lofi | Mood::HipHop) { 0.06 * beat } else { 0.0 };
    // Tangga nada lima nada: selalu enak dengan akornya.
    let scale: [i32; 5] = if minor { [0, 3, 5, 7, 10] } else { [0, 2, 4, 7, 9] };
    // Motif dua birama: tiap ketuk 1/8, nada atau diam.
    let motif: Vec<Option<i32>> = {
        let mut at = d.pick(5) as i32;
        let dense = match m {
            Mood::Calm | Mood::Sad | Mood::Cinema => 0.3,
            Mood::Lofi | Mood::Acoustic | Mood::Tense => 0.42,
            _ => 0.6,
        };
        (0..16)
            .map(|i| {
                at = (at + [-2, -1, -1, 0, 1, 1, 2][d.pick(7)]).clamp(-2, 7);
                (d.next() < if i % 4 == 0 { dense + 0.3 } else { dense }).then_some(at)
            })
            .collect()
    };
    for b in 0..bars {
        let t = b as f32 * bar;
        let (deg, min) = chords[b % 4];
        let low = root + deg;
        let triad = [0, if min { 3 } else { 4 }, 7];
        // Pembuka dan penutup lebih sepi; di tengah ada jeda sebelum ramai lagi.
        let part = b * 8 / bars;
        let full = !(part == 0 || part == 4 || b + 2 >= bars) || !tune;
        let soft = b + 2 >= bars && tune;
        let near = |k: i32| (low + k - 12 * ((low + k - root + 3).div_euclid(12))) as f32;
        // Akor
        match m {
            Mood::Lofi => {
                for (i, k) in triad.into_iter().chain([if min { 10 } else { 11 }]).enumerate() {
                    note(&mut o, t + i as f32 * 0.012, beat * 1.6, near(k) , 0.1, (i as f32 - 1.5) * 0.2, Tone::Piano);
                    note(&mut o, t + beat * 2.5 + swing + i as f32 * 0.012, beat, near(k), 0.075, (i as f32 - 1.5) * 0.2, Tone::Piano);
                }
            }
            Mood::Pop | Mood::Party => {
                for q in 0..4 {
                    for (i, k) in triad.into_iter().enumerate() {
                        note(&mut o, t + q as f32 * beat + if m == Mood::Party { beat * 0.5 } else { 0.0 }, beat * 0.5, near(k), 0.075, (i as f32 - 1.0) * 0.3, if m == Mood::Party { Tone::Saw } else { Tone::Piano });
                    }
                }
            }
            Mood::Edm => {
                for q in 0..8 {
                    for (i, k) in triad.into_iter().enumerate() {
                        note(&mut o, t + q as f32 * beat * 0.5, beat * 0.32, near(k), if full { 0.055 } else { 0.035 }, (i as f32 - 1.0) * 0.5, Tone::Saw);
                    }
                }
            }
            Mood::Cinema | Mood::Tense | Mood::Sad | Mood::Calm => {
                let tone = if matches!(m, Mood::Calm | Mood::Sad) { Tone::Pad } else { Tone::Strings };
                for (i, k) in triad.into_iter().enumerate() {
                    note(&mut o, t, bar, near(k), 0.07, (i as f32 - 1.0) * 0.5, tone);
                    note(&mut o, t, bar, near(k) + 12.0, 0.03, (1.0 - i as f32) * 0.6, tone);
                }
                if m == Mood::Tense {
                    for q in 0..16 {
                        note(&mut o, t + q as f32 * beat * 0.25, beat * 0.12, (low - 12) as f32, if q % 4 == 0 { 0.13 } else { 0.07 }, 0.0, Tone::Pluck);
                    }
                }
                if m == Mood::Cinema && full {
                    for (q, k) in [0, 1, 2, 1, 0, 1, 2, 1].into_iter().enumerate() {
                        note(&mut o, t + q as f32 * beat * 0.5, beat * 0.4, near(triad[k]) + 12.0, 0.05, 0.3, Tone::Pluck);
                    }
                }
            }
            Mood::HipHop | Mood::Retro | Mood::Happy | Mood::Acoustic => {
                let tone = match m {
                    Mood::HipHop => Tone::Bell,
                    Mood::Retro => Tone::Square,
                    Mood::Happy => Tone::Pluck,
                    _ => Tone::Guitar,
                };
                let order = [[0, 1, 2, 1, 0, 1, 2, 1], [0, 2, 1, 2, 0, 2, 1, 2], [0, 1, 2, 0, 1, 2, 1, 0]][s.n % 3];
                for (q, k) in order.into_iter().enumerate() {
                    let vol = if m == Mood::Retro { 0.05 } else { 0.1 };
                    note(&mut o, t + q as f32 * beat * 0.5 + if q % 2 == 1 { swing } else { 0.0 }, beat * 0.4, near(triad[k]), vol, if q % 2 == 0 { -0.3 } else { 0.3 }, tone);
                }
                if matches!(m, Mood::Acoustic | Mood::Happy) {
                    for (i, k) in triad.into_iter().enumerate() {
                        for q in [1, 3] {
                            note(&mut o, t + q as f32 * beat + i as f32 * 0.012, beat * 0.5, near(k), 0.06, 0.2, Tone::Guitar);
                        }
                    }
                }
            }
        }
        // Bas
        let deep = low - 24 - 12 * ((low - 24 - 33).max(0) / 12);
        match m {
            Mood::Calm | Mood::Sad => note(&mut o, t, bar * 0.9, deep as f32, 0.16, 0.0, Tone::Sub),
            Mood::Cinema | Mood::Tense => note(&mut o, t, bar * 0.95, deep as f32, 0.2, 0.0, Tone::Bass),
            Mood::Edm | Mood::Party | Mood::Retro if full => (0..8).for_each(|q| note(&mut o, t + q as f32 * beat * 0.5, beat * 0.3, deep as f32 + if q % 2 == 1 && m == Mood::Retro { 12.0 } else { 0.0 }, if q % 2 == 0 && m != Mood::Retro { 0.12 } else { 0.2 }, 0.0, Tone::Bass)),
            _ if full => {
                for (q, l) in [(0.0, 1.2), (1.5, 0.6), (2.5, 0.9)] {
                    note(&mut o, t + q * beat, l * beat, deep as f32, 0.22, 0.0, if m == Mood::HipHop { Tone::Sub } else { Tone::Bass });
                }
            }
            _ => {}
        }
        // Ketukan
        if full && !matches!(m, Mood::Calm | Mood::Sad) {
            let (kicks, snares, hats): (&[f32], &[f32], f32) = match m {
                Mood::Edm | Mood::Party => (&[0.0, 1.0, 2.0, 3.0], &[1.0, 3.0], 0.5),
                Mood::Lofi => (&[0.0, 1.75, 2.5], &[1.0, 3.0], 0.5),
                Mood::HipHop => (&[0.0, 0.75, 2.25], &[1.0, 3.0], 0.25),
                Mood::Cinema => (&[0.0, 2.5, 3.0], &[], 4.0),
                Mood::Tense => (&[0.0, 2.0], &[], 0.5),
                Mood::Acoustic => (&[0.0, 2.0], &[1.0, 3.0], 1.0),
                _ => (&[0.0, 2.0, 2.5], &[1.0, 3.0], 0.5),
            };
            let quiet = if matches!(m, Mood::Acoustic | Mood::Lofi) { 0.6 } else { 1.0 };
            kicks.iter().for_each(|q| kick(&mut drums, t + q * beat, 0.5 * quiet));
            snares.iter().for_each(|q| snare(&mut drums, t + q * beat, 0.26 * quiet, &mut d));
            let mut q = 0.0;
            while q < 4.0 && hats < 4.0 {
                let odd = (q / hats) as usize % 2 == 1;
                hiss(&mut drums, t + q * beat + if odd { swing } else { 0.0 }, if odd && matches!(m, Mood::Edm | Mood::Party) { 0.05 } else { 0.018 }, 6500.0, 15000.0, if odd { 0.16 } else { 0.11 } * quiet, &mut d);
                q += hats;
            }
            if b % 8 == 7 {
                for q in 0..4 {
                    snare(&mut drums, t + (3.0 + q as f32 * 0.25) * beat, 0.1 + 0.05 * q as f32, &mut d);
                }
            }
            if b % 8 == 1 && b > 1 {
                hiss(&mut drums, t, 0.5, 4000.0, 14000.0, 0.14, &mut d);
            }
        }
        // Melodi: motif yang diulang, dengan jawaban yang sedikit berbeda.
        if tune && b >= 2 && !soft && part != 4 {
            let tone = match m {
                Mood::Lofi | Mood::Sad | Mood::Pop => Tone::Piano,
                Mood::Cinema | Mood::Tense => Tone::Strings,
                Mood::Calm | Mood::HipHop => Tone::Bell,
                Mood::Edm => Tone::Saw,
                Mood::Retro | Mood::Party => Tone::Square,
                Mood::Happy => Tone::Bell,
                Mood::Acoustic => Tone::Guitar,
            };
            let vol = match tone {
                Tone::Square | Tone::Saw => 0.06,
                Tone::Strings => 0.07,
                _ => 0.13,
            };
            for q in 0..8usize {
                let i = (b % 2) * 8 + q;
                if let Some(k) = motif[i] {
                    let k = if b % 4 == 3 && q >= 4 { 4 - k.min(4) } else { k };
                    let key = root + 12 + scale[k.rem_euclid(5) as usize] + 12 * k.div_euclid(5);
                    note(&mut o, t + q as f32 * beat * 0.5 + if q % 2 == 1 { swing } else { 0.0 }, beat * 0.45, key as f32, vol, 0.15, tone);
                }
            }
        }
    }
    let wet = match m {
        Mood::Cinema | Mood::Calm | Mood::Sad => 0.5,
        Mood::Retro | Mood::HipHop => 0.12,
        _ => 0.25,
    };
    let mut room = o.clone();
    crate::sound::hall(&mut room);
    for ((v, r), k) in o.iter_mut().zip(&room).zip(&drums) {
        for i in 0..2 {
            v[i] = v[i] * (1.0 - wet) + r[i] * wet + k[i];
        }
    }
    if m == Mood::Lofi {
        crate::sound::vinyl(&mut o);
    }
    finish(&mut o, -15.0, bars as f32 * bar);
    o
}
/// Samakan kerasnya, cegah pecah, dan pudarkan ujungnya.
fn finish(o: &mut [Stereo], lufs: f32, end: f32) {
    let l = crate::sound::loudness(o);
    let g = if l > -60.0 { 10f32.powf((lufs - l) / 20.0) } else { 1.0 };
    let n = o.len();
    let tail = ((n as f32 / SR - end).max(0.05) * SR) as usize;
    for (i, v) in o.iter_mut().enumerate() {
        let f = ((n - i) as f32 / tail as f32).min(1.0);
        *v = v.map(|x| (x * g).tanh().clamp(-0.98, 0.98) * f);
    }
}

/// Iringan untuk "suara jadi lagu": tanpa melodi, sepanjang `secs`. Juga akor tiap birama (nada MIDI).
pub fn backing(mood: Mood, secs: f32) -> (Vec<Stereo>, f32, Vec<[f32; 3]>) {
    let s = Song { mood, n: 0 };
    let bar = 240.0 / s.bpm();
    let bars = ((secs / bar).ceil() as usize).max(1);
    let chords = progression(mood.base().2, mood as usize);
    let v = (0..bars).map(|b| chords[b % 4]).map(|(d, m)| [0, if m { 3 } else { 4 }, 7].map(|k| (s.root() + d + k) as f32)).collect();
    (compose(s, bars, false), s.bpm(), v)
}

// ---------- Efek suara ----------

#[derive(Clone, Copy, PartialEq)]
enum W {
    Sine,
    Tri,
    Square,
    Saw,
    /// Derau tersaring; frekuensinya bergerak.
    Noise,
    /// Letupan acak; frekuensi = kerapatan per detik.
    Pops,
}
use W::*;
/// Mulai, lama, jenis, frekuensi awal, frekuensi akhir, keras, waktu naik, lengkung turun (0 = rata).
type Ev = (f32, f32, W, f32, f32, f32, f32, f32);

pub struct Sfx {
    pub name: &'static str,
    pub group: usize,
    ev: &'static [Ev],
    hall: bool,
    /// Ulangi rangkaiannya: berapa kali, jaraknya.
    again: (u32, f32),
}
pub const SFX_GROUPS: [&str; 7] = ["Transisi", "Antarmuka", "Komedi", "Alam", "Sekitar", "Aksi", "Suasana"];
const fn fx(name: &'static str, group: usize, hall: bool, again: (u32, f32), ev: &'static [Ev]) -> Sfx {
    Sfx { name, group, ev, hall, again }
}
const ONCE: (u32, f32) = (1, 0.0);
pub const SFX: &[Sfx] = &[
    fx("Wus pendek", 0, false, ONCE, &[(0.0, 0.35, Noise, 400.0, 5200.0, 0.9, 0.16, 2.0)]),
    fx("Wus panjang", 0, false, ONCE, &[(0.0, 1.0, Noise, 250.0, 3800.0, 0.9, 0.55, 2.0)]),
    fx("Wus turun", 0, false, ONCE, &[(0.0, 0.6, Noise, 6000.0, 300.0, 0.9, 0.1, 2.0)]),
    fx("Wus ganda", 0, false, (2, 0.22), &[(0.0, 0.26, Noise, 600.0, 4800.0, 0.8, 0.12, 2.0)]),
    fx("Sabetan", 0, false, ONCE, &[(0.0, 0.18, Noise, 1200.0, 9000.0, 1.0, 0.07, 2.0)]),
    fx("Menanjak", 0, true, ONCE, &[(0.0, 2.4, Noise, 300.0, 8000.0, 0.5, 2.3, 0.0), (0.0, 2.4, Saw, 110.0, 880.0, 0.18, 2.3, 0.0)]),
    fx("Menurun", 0, true, ONCE, &[(0.0, 1.8, Saw, 660.0, 60.0, 0.3, 0.02, 1.0), (0.0, 1.8, Noise, 5000.0, 200.0, 0.4, 0.02, 1.5)]),
    fx("Dentuman bas", 0, true, ONCE, &[(0.0, 1.6, Sine, 120.0, 28.0, 1.0, 0.004, 3.0), (0.0, 0.2, Noise, 900.0, 200.0, 0.5, 0.002, 6.0)]),
    fx("Dentuman sinema", 0, true, ONCE, &[(0.0, 2.6, Sine, 70.0, 32.0, 1.0, 0.004, 2.5), (0.0, 2.0, Saw, 55.0, 41.0, 0.35, 0.01, 3.0), (0.0, 0.5, Noise, 1500.0, 150.0, 0.7, 0.002, 5.0)]),
    fx("Kaset berhenti", 0, false, ONCE, &[(0.0, 0.9, Saw, 330.0, 24.0, 0.5, 0.004, 0.4), (0.0, 0.9, Tri, 495.0, 30.0, 0.3, 0.004, 0.4)]),
    fx("Gesekan piringan", 0, false, ONCE, &[(0.0, 0.12, Noise, 900.0, 3400.0, 1.0, 0.03, 1.0), (0.12, 0.1, Noise, 3400.0, 800.0, 1.0, 0.02, 1.0), (0.25, 0.16, Noise, 700.0, 4200.0, 1.0, 0.03, 1.0)]),
    fx("Klik", 1, false, ONCE, &[(0.0, 0.03, Square, 1800.0, 900.0, 0.6, 0.001, 6.0)]),
    fx("Klik lembut", 1, false, ONCE, &[(0.0, 0.05, Sine, 900.0, 500.0, 0.8, 0.002, 6.0)]),
    fx("Letup", 1, false, ONCE, &[(0.0, 0.09, Sine, 320.0, 980.0, 0.9, 0.004, 4.0)]),
    fx("Letup beruntun", 1, false, (3, 0.11), &[(0.0, 0.08, Sine, 420.0, 1200.0, 0.8, 0.004, 4.0)]),
    fx("Ding", 1, true, ONCE, &[(0.0, 1.4, Sine, 1568.0, 1568.0, 0.7, 0.002, 4.0), (0.0, 0.9, Sine, 4327.0, 4327.0, 0.2, 0.002, 6.0)]),
    fx("Ding dong", 1, true, ONCE, &[(0.0, 1.0, Tri, 659.0, 659.0, 0.7, 0.003, 4.0), (0.45, 1.4, Tri, 523.0, 523.0, 0.7, 0.003, 4.0)]),
    fx("Notifikasi", 1, false, ONCE, &[(0.0, 0.18, Sine, 880.0, 880.0, 0.7, 0.004, 3.0), (0.12, 0.5, Sine, 1318.0, 1318.0, 0.7, 0.004, 4.0)]),
    fx("Pesan masuk", 1, false, ONCE, &[(0.0, 0.1, Tri, 1046.0, 1046.0, 0.7, 0.003, 3.0), (0.09, 0.1, Tri, 1318.0, 1318.0, 0.7, 0.003, 3.0), (0.18, 0.35, Tri, 1568.0, 1568.0, 0.7, 0.003, 4.0)]),
    fx("Berhasil", 1, true, ONCE, &[(0.0, 0.2, Tri, 523.0, 523.0, 0.6, 0.004, 2.0), (0.12, 0.2, Tri, 659.0, 659.0, 0.6, 0.004, 2.0), (0.24, 0.8, Tri, 784.0, 784.0, 0.7, 0.004, 3.0), (0.24, 0.8, Tri, 1046.0, 1046.0, 0.5, 0.004, 3.0)]),
    fx("Gagal", 1, false, ONCE, &[(0.0, 0.22, Square, 220.0, 208.0, 0.45, 0.004, 1.0), (0.26, 0.5, Square, 165.0, 147.0, 0.45, 0.004, 1.5)]),
    fx("Jawaban salah", 1, false, ONCE, &[(0.0, 0.7, Saw, 116.0, 112.0, 0.5, 0.004, 0.3), (0.0, 0.7, Square, 123.0, 119.0, 0.35, 0.004, 0.3)]),
    fx("Hitung mundur", 1, false, (3, 1.0), &[(0.0, 0.16, Sine, 880.0, 880.0, 0.8, 0.003, 1.5)]),
    fx("Bip panjang", 1, false, ONCE, &[(0.0, 0.9, Sine, 1000.0, 1000.0, 0.6, 0.004, 0.0)]),
    fx("Ketikan", 1, false, (9, 0.115), &[(0.0, 0.02, Noise, 3200.0, 1800.0, 0.9, 0.001, 5.0), (0.045, 0.02, Noise, 1800.0, 1200.0, 0.5, 0.001, 5.0)]),
    fx("Jepretan kamera", 1, false, ONCE, &[(0.0, 0.03, Noise, 4200.0, 2600.0, 1.0, 0.001, 4.0), (0.07, 0.06, Noise, 2600.0, 1400.0, 0.9, 0.002, 4.0), (0.0, 0.05, Square, 160.0, 90.0, 0.3, 0.001, 5.0)]),
    fx("Boing", 2, false, ONCE, &[(0.0, 0.16, Tri, 160.0, 520.0, 0.8, 0.004, 0.2), (0.16, 0.14, Tri, 520.0, 220.0, 0.7, 0.002, 0.2), (0.3, 0.13, Tri, 220.0, 430.0, 0.5, 0.002, 0.2), (0.43, 0.25, Tri, 430.0, 250.0, 0.4, 0.002, 2.0)]),
    fx("Siulan naik", 2, false, ONCE, &[(0.0, 0.7, Sine, 500.0, 2100.0, 0.7, 0.03, 0.3)]),
    fx("Siulan turun", 2, false, ONCE, &[(0.0, 0.9, Sine, 2100.0, 380.0, 0.7, 0.03, 0.3)]),
    fx("Melompat", 2, false, ONCE, &[(0.0, 0.26, Square, 230.0, 760.0, 0.4, 0.003, 1.2)]),
    fx("Koin", 2, false, ONCE, &[(0.0, 0.09, Square, 988.0, 988.0, 0.4, 0.002, 0.3), (0.08, 0.5, Square, 1319.0, 1319.0, 0.4, 0.002, 3.0)]),
    fx("Naik level", 2, false, ONCE, &[(0.0, 0.1, Square, 392.0, 392.0, 0.4, 0.002, 0.4), (0.1, 0.1, Square, 523.0, 523.0, 0.4, 0.002, 0.4), (0.2, 0.1, Square, 659.0, 659.0, 0.4, 0.002, 0.4), (0.3, 0.5, Square, 784.0, 784.0, 0.4, 0.002, 2.5)]),
    fx("Kalah", 2, false, ONCE, &[(0.0, 0.3, Tri, 392.0, 380.0, 0.7, 0.01, 0.5), (0.32, 0.3, Tri, 370.0, 358.0, 0.7, 0.01, 0.5), (0.64, 0.3, Tri, 349.0, 338.0, 0.7, 0.01, 0.5), (0.96, 1.0, Tri, 330.0, 290.0, 0.7, 0.01, 1.2)]),
    fx("Badum tss", 2, false, ONCE, &[(0.0, 0.16, Sine, 190.0, 90.0, 1.0, 0.002, 4.0), (0.17, 0.16, Sine, 150.0, 70.0, 1.0, 0.002, 4.0), (0.4, 0.9, Noise, 9000.0, 7000.0, 0.7, 0.002, 4.0), (0.4, 0.12, Noise, 2200.0, 1500.0, 0.8, 0.002, 4.0)]),
    fx("Kwek", 2, false, (2, 0.24), &[(0.0, 0.16, Saw, 420.0, 300.0, 0.5, 0.01, 1.0), (0.0, 0.16, Noise, 1300.0, 1000.0, 0.4, 0.01, 1.0)]),
    fx("Gelembung", 2, false, (4, 0.13), &[(0.0, 0.09, Sine, 260.0, 900.0, 0.7, 0.01, 2.0)]),
    fx("Klakson mainan", 2, false, (2, 0.3), &[(0.0, 0.2, Saw, 466.0, 440.0, 0.4, 0.01, 0.5), (0.0, 0.2, Square, 587.0, 560.0, 0.25, 0.01, 0.5)]),
    fx("Hujan", 3, false, ONCE, &[(0.0, 8.0, Noise, 5200.0, 5200.0, 0.35, 0.8, 0.0), (0.0, 8.0, Pops, 260.0, 260.0, 0.35, 0.8, 0.0)]),
    fx("Hujan deras", 3, false, ONCE, &[(0.0, 8.0, Noise, 3000.0, 3000.0, 0.6, 0.6, 0.0), (0.0, 8.0, Noise, 7000.0, 7000.0, 0.35, 0.6, 0.0), (0.0, 8.0, Pops, 500.0, 500.0, 0.3, 0.6, 0.0)]),
    fx("Guntur", 3, true, ONCE, &[(0.0, 0.25, Noise, 2400.0, 500.0, 0.9, 0.004, 4.0), (0.1, 3.6, Noise, 160.0, 70.0, 1.0, 0.15, 2.0), (0.6, 2.4, Noise, 110.0, 60.0, 0.9, 0.3, 2.0)]),
    fx("Angin", 3, false, ONCE, &[(0.0, 3.0, Noise, 260.0, 620.0, 0.6, 1.2, 0.0), (2.0, 3.0, Noise, 640.0, 300.0, 0.6, 1.0, 0.0), (4.2, 3.6, Noise, 280.0, 560.0, 0.6, 1.4, 1.0)]),
    fx("Ombak", 3, false, (2, 3.8), &[(0.0, 3.6, Noise, 500.0, 2600.0, 0.6, 1.5, 1.5), (1.4, 2.8, Noise, 5000.0, 3000.0, 0.3, 0.4, 2.0)]),
    fx("Tetes air", 3, true, (3, 0.62), &[(0.0, 0.07, Sine, 700.0, 1900.0, 0.8, 0.004, 3.0)]),
    fx("Api unggun", 3, false, ONCE, &[(0.0, 7.0, Noise, 420.0, 420.0, 0.3, 0.5, 0.0), (0.0, 7.0, Pops, 16.0, 16.0, 1.0, 0.3, 0.0)]),
    fx("Jangkrik", 3, false, (7, 0.62), &[(0.0, 0.05, Sine, 4600.0, 4600.0, 0.4, 0.01, 0.5), (0.08, 0.05, Sine, 4600.0, 4600.0, 0.4, 0.01, 0.5), (0.16, 0.05, Sine, 4600.0, 4600.0, 0.4, 0.01, 0.5)]),
    fx("Burung", 3, true, (3, 1.1), &[(0.0, 0.09, Sine, 3200.0, 4300.0, 0.5, 0.01, 0.5), (0.13, 0.09, Sine, 4200.0, 3100.0, 0.5, 0.01, 0.5), (0.3, 0.2, Sine, 3000.0, 4600.0, 0.5, 0.02, 0.6)]),
    fx("Tepuk tangan", 4, true, ONCE, &[(0.0, 4.5, Pops, 90.0, 140.0, 1.0, 0.4, 0.8), (0.0, 4.5, Noise, 1500.0, 1700.0, 0.2, 0.6, 0.8)]),
    fx("Sorak penonton", 4, true, ONCE, &[(0.0, 4.0, Noise, 900.0, 1300.0, 0.7, 0.7, 0.8), (0.0, 4.0, Noise, 2300.0, 2800.0, 0.35, 0.8, 0.8), (0.0, 4.0, Pops, 70.0, 90.0, 0.6, 0.6, 0.8)]),
    fx("Ketukan pintu", 4, true, (3, 0.24), &[(0.0, 0.12, Sine, 210.0, 120.0, 1.0, 0.002, 5.0), (0.0, 0.05, Noise, 900.0, 500.0, 0.6, 0.001, 5.0)]),
    fx("Langkah kaki", 4, false, (5, 0.5), &[(0.0, 0.09, Noise, 380.0, 180.0, 1.0, 0.004, 4.0), (0.1, 0.05, Noise, 900.0, 600.0, 0.4, 0.004, 4.0)]),
    fx("Detik jam", 4, false, (6, 0.5), &[(0.0, 0.025, Noise, 3600.0, 2600.0, 1.0, 0.001, 5.0), (0.0, 0.03, Sine, 2400.0, 2200.0, 0.4, 0.001, 5.0)]),
    fx("Alarm", 4, false, (6, 0.5), &[(0.0, 0.11, Square, 2050.0, 2050.0, 0.35, 0.002, 0.0), (0.16, 0.11, Square, 2050.0, 2050.0, 0.35, 0.002, 0.0)]),
    fx("Telepon lama", 4, false, (2, 1.8), &[(0.0, 1.1, Pops, 26.0, 26.0, 0.2, 0.01, 0.0), (0.0, 1.1, Sine, 1320.0, 1320.0, 0.4, 0.01, 0.0), (0.0, 1.1, Sine, 1060.0, 1060.0, 0.4, 0.01, 0.0)]),
    fx("Sirene", 4, false, (3, 1.2), &[(0.0, 0.6, Tri, 620.0, 1250.0, 0.6, 0.02, 0.0), (0.6, 0.6, Tri, 1250.0, 620.0, 0.6, 0.004, 0.0)]),
    fx("Lonceng", 4, true, ONCE, &[(0.0, 3.6, Sine, 392.0, 392.0, 0.7, 0.003, 3.0), (0.0, 2.6, Sine, 1082.0, 1082.0, 0.35, 0.003, 4.0), (0.0, 1.8, Sine, 2116.0, 2116.0, 0.2, 0.003, 5.0)]),
    fx("Pukulan", 5, false, ONCE, &[(0.0, 0.16, Sine, 160.0, 50.0, 1.0, 0.002, 4.0), (0.0, 0.08, Noise, 1700.0, 500.0, 1.0, 0.001, 4.0)]),
    fx("Tebasan pedang", 5, true, ONCE, &[(0.0, 0.16, Noise, 2500.0, 9000.0, 0.8, 0.07, 2.0), (0.14, 0.8, Sine, 3150.0, 3100.0, 0.35, 0.002, 4.0), (0.14, 0.7, Sine, 4730.0, 4690.0, 0.25, 0.002, 5.0)]),
    fx("Ledakan", 5, true, ONCE, &[(0.0, 0.4, Noise, 3000.0, 400.0, 1.0, 0.002, 3.0), (0.0, 2.4, Noise, 300.0, 60.0, 1.0, 0.01, 3.0), (0.0, 1.2, Sine, 90.0, 26.0, 1.0, 0.003, 3.0)]),
    fx("Laser", 5, false, ONCE, &[(0.0, 0.3, Saw, 2400.0, 180.0, 0.5, 0.002, 1.5)]),
    fx("Laser beruntun", 5, false, (4, 0.13), &[(0.0, 0.12, Square, 1900.0, 300.0, 0.4, 0.002, 1.5)]),
    fx("Mesin menyala", 5, false, ONCE, &[(0.0, 0.7, Saw, 38.0, 52.0, 0.7, 0.05, 0.0), (0.7, 2.2, Saw, 95.0, 62.0, 0.8, 0.02, 0.4), (0.0, 2.9, Noise, 220.0, 300.0, 0.4, 0.05, 0.4)]),
    fx("Kaca pecah", 5, true, ONCE, &[(0.0, 0.05, Noise, 5000.0, 3000.0, 1.0, 0.001, 3.0), (0.02, 1.0, Pops, 160.0, 14.0, 1.0, 0.002, 2.5), (0.0, 0.6, Sine, 5200.0, 5100.0, 0.2, 0.001, 5.0), (0.05, 0.5, Sine, 6900.0, 6800.0, 0.2, 0.001, 5.0)]),
    fx("Setrum", 5, false, ONCE, &[(0.0, 0.8, Saw, 100.0, 104.0, 0.4, 0.004, 0.4), (0.0, 0.8, Pops, 420.0, 240.0, 0.8, 0.004, 0.4)]),
    fx("Detak jantung", 6, false, (4, 0.95), &[(0.0, 0.16, Sine, 66.0, 42.0, 1.0, 0.01, 3.0), (0.24, 0.16, Sine, 58.0, 38.0, 0.8, 0.01, 3.0)]),
    fx("Mencekam", 6, true, ONCE, &[(0.0, 4.0, Saw, 58.0, 55.0, 0.35, 1.5, 0.5), (0.0, 4.0, Saw, 61.5, 58.0, 0.3, 1.5, 0.5), (0.0, 4.0, Noise, 200.0, 500.0, 0.3, 2.0, 0.5)]),
    fx("Kejutan", 6, true, ONCE, &[(0.0, 0.9, Saw, 466.0, 470.0, 0.35, 0.003, 2.0), (0.0, 0.9, Saw, 494.0, 498.0, 0.35, 0.003, 2.0), (0.0, 0.9, Saw, 659.0, 664.0, 0.3, 0.003, 2.0), (0.0, 0.3, Sine, 90.0, 40.0, 0.9, 0.003, 3.0)]),
    fx("Kerlip ajaib", 6, true, ONCE, &[(0.0, 0.4, Sine, 1568.0, 1568.0, 0.35, 0.003, 4.0), (0.08, 0.4, Sine, 1976.0, 1976.0, 0.35, 0.003, 4.0), (0.16, 0.4, Sine, 2349.0, 2349.0, 0.35, 0.003, 4.0), (0.24, 0.4, Sine, 3136.0, 3136.0, 0.35, 0.003, 4.0), (0.32, 0.9, Sine, 3951.0, 3951.0, 0.3, 0.003, 4.0)]),
    fx("Gulungan tambur", 6, false, (34, 0.055), &[(0.0, 0.05, Noise, 1900.0, 1500.0, 0.7, 0.002, 2.5), (0.0, 0.05, Sine, 190.0, 170.0, 0.4, 0.002, 2.5)]),
    fx("Terompet kemenangan", 6, true, ONCE, &[(0.0, 0.16, Saw, 523.0, 523.0, 0.35, 0.015, 0.3), (0.18, 0.16, Saw, 523.0, 523.0, 0.35, 0.015, 0.3), (0.36, 0.16, Saw, 523.0, 523.0, 0.35, 0.015, 0.3), (0.54, 1.3, Saw, 698.0, 698.0, 0.35, 0.02, 1.0), (0.54, 1.3, Saw, 880.0, 880.0, 0.3, 0.02, 1.0), (0.54, 1.3, Saw, 1046.0, 1046.0, 0.25, 0.02, 1.0)]),
    fx("Semut TV", 6, false, ONCE, &[(0.0, 2.0, Noise, 4200.0, 4200.0, 0.6, 0.01, 0.0), (0.0, 2.0, Noise, 9000.0, 9000.0, 0.5, 0.01, 0.0)]),
    fx("Rusak digital", 6, false, ONCE, &[(0.0, 0.06, Square, 1400.0, 1400.0, 0.4, 0.001, 0.0), (0.08, 0.04, Noise, 6000.0, 2000.0, 0.8, 0.001, 0.0), (0.15, 0.09, Square, 320.0, 340.0, 0.4, 0.001, 0.0), (0.26, 0.03, Square, 2600.0, 2600.0, 0.4, 0.001, 0.0), (0.31, 0.12, Pops, 900.0, 300.0, 0.9, 0.001, 0.0)]),
];
impl Sfx {
    pub fn seconds(&self) -> f32 {
        let one = self.ev.iter().map(|e| e.0 + e.1).fold(0.0, f32::max);
        one + (self.again.0 - 1) as f32 * self.again.1 + if self.hall { 0.9 } else { 0.05 }
    }
    pub fn render(&self) -> Vec<Stereo> {
        let mut o = vec![[0f32; 2]; (self.seconds() * SR) as usize];
        let mut d = Dice(0x51ED_270B ^ self.name.bytes().fold(7u32, |h, b| h.wrapping_mul(31).wrapping_add(b as u32)));
        for r in 0..self.again.0 {
            for e in self.ev {
                event(&mut o, e, r as f32 * self.again.1, &mut d);
            }
        }
        if self.hall {
            crate::sound::hall(&mut o);
        }
        let peak = o.iter().flatten().fold(0f32, |m, v| m.max(v.abs())).max(1e-4);
        let n = o.len();
        for (i, v) in o.iter_mut().enumerate() {
            let f = ((n - i) as f32 / (0.04 * SR)).min(1.0);
            *v = v.map(|x| x / peak * 0.85 * f);
        }
        o
    }
}
fn event(o: &mut [Stereo], &(at, dur, w, f0, f1, vol, rise, fall): &Ev, shift: f32, d: &mut Dice) {
    let from = ((at + shift) * SR) as usize;
    let n = (dur * SR) as usize;
    let mut p = 0f32;
    // Saringan pita untuk derau, satu per telinga supaya terasa lebar.
    let mut z = [[0f32; 2]; 2];
    let mut pop = [0f32; 2];
    for k in 0..n {
        let Some(s) = o.get_mut(from + k) else { break };
        let (t, q) = (k as f32 / SR, k as f32 / n as f32);
        let f = f0 * (f1 / f0).powf(q);
        let mut e = (t / rise).min(1.0) * vol * ((1.0 - q) * 40.0).min(1.0);
        if fall > 0.0 {
            e *= (-((t - rise).max(0.0) / (dur - rise).max(0.01)) * fall).exp();
        }
        p = (p + f / SR).fract();
        let v = match w {
            Sine => [(p * TAU).sin(); 2],
            Tri => [1.0 - 4.0 * (p - 0.5).abs(); 2],
            Square => [if p < 0.5 { 0.7 } else { -0.7 }; 2],
            Saw => [2.0 * p - 1.0; 2],
            Noise => {
                let g = 2.0 * (std::f32::consts::PI * f.min(11_000.0) / SR).sin();
                std::array::from_fn(|c| {
                    let b = &mut z[c];
                    b[0] += g * b[1];
                    let hp = d.noise() - b[0] - 0.7 * b[1];
                    b[1] += g * hp;
                    b[1] * 1.6
                })
            }
            Pops => std::array::from_fn(|c| {
                if d.next() < f / SR {
                    pop[c] = d.noise();
                }
                pop[c] *= 0.965;
                pop[c] * d.noise().abs().sqrt()
            }),
        };
        s[0] += v[0] * e;
        s[1] += v[1] * e;
    }
}
