// Prevents a console from opening on Windows in the final version.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    typhive_lib::run()
}
