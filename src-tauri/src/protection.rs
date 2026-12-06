use std::path::Path;

const NATIVE_EXTENSIONS: &[&str] = &[
    "exe", "dll", "sys", "ocx", "cpl", "scr", "com", "efi", "mui", "drv", "ax", "node", "pyd",
    "msi", "msp", "mst", "so", "dylib", "bin", "elf", "out", "run", "appimage", "ko", "o", "a",
    "lib", "obj", "pdb", "winmd", "tlb", "rll", "acm", "tsp", "fon", "ime", "flt", "x64", "x86",
    "dat",
];

pub fn hidden_program(path: &Path) -> bool {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    if ext.is_empty() || NATIVE_EXTENSIONS.contains(&ext.as_str()) {
        return false;
    }
    let mut head = [0u8; 4];
    let read = std::fs::File::open(path)
        .and_then(|mut f| std::io::Read::read(&mut f, &mut head))
        .unwrap_or(0);
    if read < 4 {
        return false;
    }
    head.starts_with(b"MZ")
        || head == *b"\x7fELF"
        || matches!(
            head,
            [0xFE, 0xED, 0xFA, 0xCE]
                | [0xFE, 0xED, 0xFA, 0xCF]
                | [0xCE, 0xFA, 0xED, 0xFE]
                | [0xCF, 0xFA, 0xED, 0xFE]
        )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn spots_programs_with_a_harmless_name() {
        let root = std::env::temp_dir().join(format!("mdm-hidden-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        let fake = root.join("invoice.pdf");
        std::fs::write(&fake, b"MZ\x90\x00rest").unwrap();
        let real = root.join("setup.exe");
        std::fs::write(&real, b"MZ\x90\x00rest").unwrap();
        let pdf = root.join("paper.pdf");
        std::fs::write(&pdf, b"%PDF-1.7").unwrap();
        let elf = root.join("song.mp3");
        std::fs::write(&elf, b"\x7fELF\x02").unwrap();
        assert!(hidden_program(&fake));
        assert!(!hidden_program(&real));
        assert!(!hidden_program(&pdf));
        assert!(hidden_program(&elf));
        let _ = std::fs::remove_dir_all(&root);
    }
}
