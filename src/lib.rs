mod options;
mod reflection;

use serde::de::DeserializeOwned;
use upstream::back::{glsl, hlsl, msl, spv, wgsl};
use upstream::valid::{Capabilities, ValidationFlags, Validator};
use wasm_bindgen::prelude::*;

use crate::options::{
    GlslParseOptions, GlslWriteOptions, HlslWriteOptions, MslWriteOptions,
    SpirvWriteOptions, WgslWriteOptions,
};
use crate::reflection::{EntryPointOutput, GlslOutput};

#[wasm_bindgen]
pub struct Module {
    module: upstream::Module,
    source: String,
    path: &'static str,
}

#[wasm_bindgen]
pub struct ModuleInfo(upstream::valid::ModuleInfo);

fn options<T: DeserializeOwned + Default>(
    options: JsValue,
) -> Result<T, JsError> {
    let options: Option<T> = serde_wasm_bindgen::from_value(options)?;
    Ok(options.unwrap_or_default())
}

fn selected<'a>(
    module: &'a upstream::Module,
    entry_point: &'a Option<(upstream::ShaderStage, String)>,
) -> impl Iterator<Item = &'a upstream::EntryPoint> {
    module.entry_points.iter().filter(move |candidate| {
        entry_point.as_ref().is_none_or(|(stage, name)| {
            candidate.stage == *stage && candidate.name == *name
        })
    })
}

#[wasm_bindgen(js_name = parseWgsl)]
pub fn parse_wgsl(source: String) -> Result<Module, JsError> {
    match upstream::front::wgsl::parse_str(&source) {
        Ok(module) => Ok(Module {
            module,
            source,
            path: "wgsl",
        }),
        Err(error) => Err(JsError::new(&error.emit_to_string(&source))),
    }
}

#[wasm_bindgen(js_name = parseGlsl)]
pub fn parse_glsl(
    source: String,
    #[wasm_bindgen(unchecked_param_type = "GlslParseOptions")] options: JsValue,
) -> Result<Module, JsError> {
    let options: GlslParseOptions = serde_wasm_bindgen::from_value(options)?;
    match upstream::front::glsl::Frontend::default()
        .parse(&options.into(), &source)
    {
        Ok(module) => Ok(Module {
            module,
            source,
            path: "glsl",
        }),
        Err(error) => Err(JsError::new(&error.emit_to_string(&source))),
    }
}

#[wasm_bindgen(js_name = parseSpirv)]
pub fn parse_spirv(bytes: &[u8]) -> Result<Module, JsError> {
    match upstream::front::spv::parse_u8_slice(bytes, &Default::default()) {
        Ok(module) => Ok(Module {
            module,
            source: String::new(),
            path: "spv",
        }),
        Err(error) => Err(JsError::new(&error.emit_to_string(""))),
    }
}

#[wasm_bindgen]
pub fn validate(module: &Module) -> Result<ModuleInfo, JsError> {
    Validator::new(ValidationFlags::all(), Capabilities::all())
        .validate(&module.module)
        .map(ModuleInfo)
        .map_err(|error| {
            JsError::new(
                &error.emit_to_string_with_path(&module.source, module.path),
            )
        })
}

#[wasm_bindgen(js_name = writeWgsl)]
pub fn write_wgsl(
    module: &Module,
    info: &ModuleInfo,
    #[wasm_bindgen(unchecked_optional_param_type = "WgslWriteOptions")]
    options: JsValue,
) -> Result<String, JsError> {
    let options: WgslWriteOptions = self::options(options)?;
    let mut flags = wgsl::WriterFlags::empty();
    options.flags.unwrap_or_default().apply(&mut flags);
    Ok(wgsl::write_string(&module.module, &info.0, flags)?)
}

#[wasm_bindgen(js_name = writeGlsl, unchecked_return_type = "GlslOutput")]
pub fn write_glsl(
    module: &Module,
    info: &ModuleInfo,
    #[wasm_bindgen(unchecked_param_type = "GlslWriteOptions")] options: JsValue,
) -> Result<JsValue, JsError> {
    let options: GlslWriteOptions = serde_wasm_bindgen::from_value(options)?;
    let mut glsl_options = glsl::Options {
        version: options::glsl_version(&options.version)?,
        ..Default::default()
    };
    options
        .flags
        .unwrap_or_default()
        .apply(&mut glsl_options.writer_flags);
    if let Some(value) = options.zero_initialize_workgroup_memory {
        glsl_options.zero_initialize_workgroup_memory = value;
    }
    for slot in options.binding_map.unwrap_or_default() {
        glsl_options.binding_map.insert(
            upstream::ResourceBinding {
                group: slot.group,
                binding: slot.binding,
            },
            slot.slot,
        );
    }
    let mut code = String::new();
    let reflection = glsl::Writer::new(
        &mut code,
        &module.module,
        &info.0,
        &glsl_options,
        &glsl::PipelineOptions {
            shader_stage: options.stage.into(),
            entry_point: options.entry_point,
            multiview: options.multiview,
        },
        upstream::proc::BoundsCheckPolicies::default(),
    )?
    .write()?;
    GlslOutput::new(code, &module.module, reflection).into_js()
}

#[wasm_bindgen(js_name = writeHlsl, unchecked_return_type = "HlslOutput")]
pub fn write_hlsl(
    module: &Module,
    info: &ModuleInfo,
    #[wasm_bindgen(unchecked_optional_param_type = "HlslWriteOptions")]
    options: JsValue,
) -> Result<JsValue, JsError> {
    let options: HlslWriteOptions = self::options(options)?;
    let mut hlsl_options = hlsl::Options::default();
    if let Some(model) = options.shader_model {
        hlsl_options.shader_model = options::shader_model(&model)?;
    }
    for (field, value) in [
        (
            &mut hlsl_options.zero_initialize_workgroup_memory,
            options.zero_initialize_workgroup_memory,
        ),
        (
            &mut hlsl_options.restrict_indexing,
            options.restrict_indexing,
        ),
        (
            &mut hlsl_options.force_loop_bounding,
            options.force_loop_bounding,
        ),
    ] {
        if let Some(value) = value {
            *field = value;
        }
    }
    let pipeline_options = hlsl::PipelineOptions {
        entry_point: options::entry_point(options.stage, options.entry_point)?,
        ..Default::default()
    };
    let mut code = String::new();
    let reflection = hlsl::Writer::new(
        &mut code,
        &hlsl_options,
        &pipeline_options,
    )
    .write(&module.module, &info.0, None)?;
    EntryPointOutput::new(
        code,
        selected(&module.module, &pipeline_options.entry_point),
        reflection.entry_point_names,
    )
    .into_js()
}

#[wasm_bindgen(js_name = writeMsl, unchecked_return_type = "MslOutput")]
pub fn write_msl(
    module: &Module,
    info: &ModuleInfo,
    #[wasm_bindgen(unchecked_optional_param_type = "MslWriteOptions")]
    options: JsValue,
) -> Result<JsValue, JsError> {
    let options: MslWriteOptions = self::options(options)?;
    let mut msl_options = msl::Options::default();
    if let Some(version) = options.lang_version {
        msl_options.lang_version = version;
    }
    for (field, value) in [
        (
            &mut msl_options.zero_initialize_workgroup_memory,
            options.zero_initialize_workgroup_memory,
        ),
        (
            &mut msl_options.force_loop_bounding,
            options.force_loop_bounding,
        ),
    ] {
        if let Some(value) = value {
            *field = value;
        }
    }
    let pipeline_options = msl::PipelineOptions {
        entry_point: options::entry_point(options.stage, options.entry_point)?,
        allow_and_force_point_size: options
            .allow_and_force_point_size
            .unwrap_or_default(),
        ..Default::default()
    };
    let (code, info) = msl::write_string(
        &module.module,
        &info.0,
        &msl_options,
        &pipeline_options,
    )?;
    EntryPointOutput::new(
        code,
        selected(&module.module, &pipeline_options.entry_point),
        info.entry_point_names,
    )
    .into_js()
}

#[wasm_bindgen(js_name = writeSpirv)]
pub fn write_spirv(
    module: &Module,
    info: &ModuleInfo,
    #[wasm_bindgen(unchecked_optional_param_type = "SpirvWriteOptions")]
    options: JsValue,
) -> Result<Vec<u32>, JsError> {
    let options: SpirvWriteOptions = self::options(options)?;
    let mut spv_options = spv::Options::default();
    if let Some(version) = options.lang_version {
        spv_options.lang_version = version;
    }
    options
        .flags
        .unwrap_or_default()
        .apply(&mut spv_options.flags);
    Ok(spv::write_vec(&module.module, &info.0, &spv_options, None)?)
}
