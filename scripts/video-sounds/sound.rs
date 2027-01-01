//! The parts of CanCut 0.5.2's src/sound.rs that its songs and sounds use, unchanged (MIT, see LICENSE-CANCUT.txt).
use crate::model::*;
use std::f32::consts::TAU;

type Stereo = [f32; 2];
const SR: f32 = SAMPLE_RATE as f32;

// ---------- Filter dasar ----------

#[derive(Clone, Copy)]
struct Biquad {
    b: [f32; 3],
    a: [f32; 2],
    z: [[f32; 2]; 2],
}
impl Biquad {
    fn new(b: [f32; 3], a: [f32; 3]) -> Self {
        Biquad { b: b.map(|v| v / a[0]), a: [a[1] / a[0], a[2] / a[0]], z: [[0.0; 2]; 2] }
    }
    fn low(f: f32, q: f32) -> Self {
        let (s, c) = (TAU * f / SR).sin_cos();
        let al = s / (2.0 * q);
        Self::new([(1.0 - c) / 2.0, 1.0 - c, (1.0 - c) / 2.0], [1.0 + al, -2.0 * c, 1.0 - al])
    }
    fn high(f: f32, q: f32) -> Self {
        let (s, c) = (TAU * f / SR).sin_cos();
        let al = s / (2.0 * q);
        Self::new([(1.0 + c) / 2.0, -1.0 - c, (1.0 + c) / 2.0], [1.0 + al, -2.0 * c, 1.0 - al])
    }
    fn peak(f: f32, q: f32, db: f32) -> Self {
        let g = 10f32.powf(db / 40.0);
        let (s, c) = (TAU * f / SR).sin_cos();
        let al = s / (2.0 * q);
        Self::new([1.0 + al * g, -2.0 * c, 1.0 - al * g], [1.0 + al / g, -2.0 * c, 1.0 - al / g])
    }
    /// Rak: `high` menaikkan sisi tinggi, selain itu sisi rendah.
    fn shelf(f: f32, db: f32, high: bool) -> Self {
        let g = 10f32.powf(db / 40.0);
        let (s, c) = (TAU * f / SR).sin_cos();
        let k = s * 2f32.sqrt() * g.sqrt();
        let m = if high { -1.0 } else { 1.0 };
        Self::new(
            [g * ((g + 1.0) - m * (g - 1.0) * c + k), m * 2.0 * g * ((g - 1.0) - m * (g + 1.0) * c), g * ((g + 1.0) - m * (g - 1.0) * c - k)],
            [(g + 1.0) + m * (g - 1.0) * c + k, m * -2.0 * ((g - 1.0) + m * (g + 1.0) * c), (g + 1.0) + m * (g - 1.0) * c - k],
        )
    }
    #[inline]
    fn run(&mut self, v: Stereo) -> Stereo {
        std::array::from_fn(|i| {
            let z = &mut self.z[i];
            let y = self.b[0] * v[i] + z[0];
            z[0] = self.b[1] * v[i] - self.a[0] * y + z[1];
            z[1] = self.b[2] * v[i] - self.a[1] * y;
            y
        })
    }
}
fn filter(d: &mut [Stereo], f: &[Biquad]) {
    let mut f = f.to_vec();
    for v in d {
        for q in &mut f {
            *v = q.run(*v);
        }
    }
}

/// Gema ruang: empat sisir sejajar dan dua peluluh.
pub(crate) fn hall(d: &mut [Stereo]) {
    let dry = d.to_vec();
    let mut sum = vec![[0f32; 2]; d.len()];
    for (k, n) in [1687usize, 1601, 2053, 2251].into_iter().enumerate() {
        for ch in 0..2 {
            let mut line = vec![0f32; n + ch * 23];
            let mut lp = 0.0;
            let l = line.len();
            for (i, v) in dry.iter().enumerate() {
                let o = line[i % l];
                lp += (o - lp) * 0.55;
                line[i % l] = v[ch] + lp * (0.86 - k as f32 * 0.01);
                sum[i][ch] += o * 0.25;
            }
        }
    }
    for n in [241usize, 83] {
        for ch in 0..2 {
            let mut line = vec![0f32; n];
            for (i, s) in sum.iter_mut().enumerate() {
                let o = line[i % n];
                let x = s[ch] + o * 0.6;
                line[i % n] = x;
                s[ch] = o - x * 0.6;
            }
        }
    }
    for (v, s) in d.iter_mut().zip(sum) {
        *v = [v[0] * 0.75 + s[0] * 0.55, v[1] * 0.75 + s[1] * 0.55];
    }
}
/// Desis dan bunyi piringan hitam, dengan tinggi nada yang sedikit bergoyang.
pub(crate) fn vinyl(d: &mut [Stereo]) {
    wobble(d, 0.55, 0.0011);
    filter(d, &[Biquad::high(70.0, 0.7), Biquad::low(6200.0, 0.7)]);
    let mut r = 0x2545_F491u32;
    let mut pop = 0f32;
    for v in d.iter_mut() {
        r ^= r << 13;
        r ^= r >> 17;
        r ^= r << 5;
        let n = r as f32 / u32::MAX as f32;
        if n > 0.99994 {
            pop = 0.05;
        }
        pop *= -0.82;
        *v = v.map(|x| x + pop + (n - 0.5) * 0.005);
    }
}
/// Tunda yang panjangnya berayun: `hz` kali per detik, sedalam `depth` detik.
fn wobble(d: &mut [Stereo], hz: f32, depth: f32) {
    let src = d.to_vec();
    for (i, v) in d.iter_mut().enumerate() {
        let back = depth * SR * (1.0 + (TAU * hz * i as f32 / SR).sin()) + 1.0;
        let x = i as f32 - back;
        if x < 0.0 {
            continue;
        }
        let (j, k) = (x as usize, x.fract());
        let (a, b) = (src[j], src[(j + 1).min(src.len() - 1)]);
        *v = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
    }
}
/// Keras suara terpadu dalam LUFS (ITU-R BS.1770, dengan gerbang).
pub fn loudness(d: &[Stereo]) -> f32 {
    let mut w = d.to_vec();
    filter(&mut w, &[Biquad::new([1.535_124_9, -2.691_696_2, 1.198_392_8], [1.0, -1.690_659_3, 0.732_480_8]), Biquad::new([1.0, -2.0, 1.0], [1.0, -1.990_047_5, 0.990_072_25])]);
    // Blok 400 ms, bergeser 100 ms.
    let step = SR as usize / 10;
    let part: Vec<f64> = w.chunks(step).map(|c| c.iter().map(|v| (v[0] * v[0] + v[1] * v[1]) as f64).sum::<f64>() / step as f64).collect();
    let mut blocks: Vec<f64> = if part.len() < 4 { vec![part.iter().sum::<f64>() / part.len().max(1) as f64] } else { part.windows(4).map(|w| w.iter().sum::<f64>() / 4.0).collect() };
    let lufs = |p: f64| -0.691 + 10.0 * p.max(1e-12).log10();
    let mean = |v: &[f64]| v.iter().sum::<f64>() / v.len().max(1) as f64;
    blocks.retain(|p| lufs(*p) > -70.0);
    let rel = lufs(mean(&blocks)) - 10.0;
    blocks.retain(|p| lufs(*p) > rel);
    if blocks.is_empty() { -70.0 } else { lufs(mean(&blocks)) as f32 }
}
