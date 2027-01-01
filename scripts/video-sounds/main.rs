//! Renders every song and sound of `musik.rs` to a 16-bit stereo WAV: `main <folder>`. `video-sounds.mjs` does the rest.
mod model {
    pub const SAMPLE_RATE: i64 = 48_000;
}
#[allow(dead_code)]
mod musik;
mod sound;

use std::{fs, thread};

fn wav(path: &str, d: &[[f32; 2]]) {
    let n = d.len() as u32 * 4;
    let mut o = Vec::with_capacity(44 + n as usize);
    o.extend(b"RIFF");
    o.extend((36 + n).to_le_bytes());
    o.extend(b"WAVEfmt ");
    o.extend(16u32.to_le_bytes());
    o.extend(1u16.to_le_bytes());
    o.extend(2u16.to_le_bytes());
    o.extend(48_000u32.to_le_bytes());
    o.extend(192_000u32.to_le_bytes());
    o.extend(4u16.to_le_bytes());
    o.extend(16u16.to_le_bytes());
    o.extend(b"data");
    o.extend(n.to_le_bytes());
    d.iter().flatten().for_each(|v| o.extend(((v.clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes()));
    fs::write(path, o).unwrap();
}

fn main() {
    let dir = std::env::args().nth(1).expect("folder");
    // One line per file: id, name, group.
    let mut list = String::new();
    for (i, s) in musik::SFX.iter().enumerate() {
        let id = format!("sfx-{:02}", i + 1);
        wav(&format!("{dir}/{id}.wav"), &s.render());
        list += &format!("{id}\t{}\t{}\n", s.name, musik::SFX_GROUPS[s.group]);
    }
    let songs = musik::Song::all();
    for s in &songs {
        list += &format!("{}\t{}\t{}\n", s.id().replace("musik-", "lagu-"), s.name(), s.mood.label());
    }
    thread::scope(|scope| {
        for half in 0..2 {
            let (songs, dir) = (&songs, &dir);
            scope.spawn(move || songs.iter().skip(half).step_by(2).for_each(|s| wav(&format!("{dir}/{}.wav", s.id().replace("musik-", "lagu-")), &s.render())));
        }
    });
    fs::write(format!("{dir}/daftar.tsv"), list).unwrap();
}
