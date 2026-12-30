import 'package:material_ui/material_ui.dart';

/// One soft hue: a ground, readable ink on it, and a dot strong enough to stand alone.
typedef Hue = ({Color ground, Color ink, Color dot});
Hue _hue(int ground, int ink, int dot) => (ground: Color(ground), ink: Color(ink), dot: Color(dot));

// The web app's OKLCH palette, converted to sRGB. Light, then dark.
final hues = <String, (Hue, Hue)>{
  'sage': (_hue(0xFFDDF1E3, 0xFF2B5139, 0xFF50986B), _hue(0xFF213327, 0xFFB8DBC3, 0xFF75B68C)),
  'lagoon': (_hue(0xFFD7F2EF, 0xFF16524F, 0xFF209993), _hue(0xFF193331, 0xFFACDCD8, 0xFF58B7B1)),
  'sky': (_hue(0xFFDAEFFC, 0xFF234D63, 0xFF408FBA), _hue(0xFF1D313C, 0xFFB2D7EE, 0xFF69AED5)),
  'slate': (_hue(0xFFE5EAFF, 0xFF3E4568, 0xFF7581C2), _hue(0xFF292D3E, 0xFFC7CFF3, 0xFF94A0DD)),
  'rose': (_hue(0xFFFBE4EE, 0xFF603A4C, 0xFFB36C8F), _hue(0xFF3A2730, 0xFFECC4D6, 0xFFD08DAC)),
  'apricot': (_hue(0xFFFBE7DA, 0xFF613F27, 0xFFB47548), _hue(0xFF3B2A1E, 0xFFECC9B2, 0xFFD1966D)),
  'sand': (_hue(0xFFF2EBD7, 0xFF53471E, 0xFF9C8437), _hue(0xFF342D1B, 0xFFDDD1AC, 0xFFB9A360)),
  'olive': (_hue(0xFFEAEED9, 0xFF474C24, 0xFF848D42), _hue(0xFF2D301D, 0xFFCFD5B0, 0xFFA3AC69)),
};

class Shades extends ThemeExtension<Shades> {
  const Shades({required this.muted, required this.line, required this.warning, required this.success, required this.dark});
  final Color muted, line, warning, success;
  final bool dark;
  @override
  Shades copyWith() => this;
  @override
  Shades lerp(Shades? other, double t) => t < .5 ? this : other ?? this;
}

extension PanokTheme on BuildContext {
  ColorScheme get colors => Theme.of(this).colorScheme;
  Shades get shades => Theme.of(this).extension<Shades>()!;
  TextTheme get type => Theme.of(this).textTheme;
  Hue hue(String? name) { final pair = hues[name] ?? hues['sage']!; return shades.dark ? pair.$2 : pair.$1; }
}

ThemeData buildTheme(Brightness brightness) {
  final dark = brightness == Brightness.dark;
  final shades = dark
      ? const Shades(muted: Color(0xFFA2ACA5), line: Color(0xFF323A35), warning: Color(0xFFF3BD5C), success: Color(0xFF80D183), dark: true)
      : const Shades(muted: Color(0xFF4D5A51), line: Color(0xFFD6DDD8), warning: Color(0xFF774914), success: Color(0xFF2F6332), dark: false);
  final surface = dark ? const Color(0xFF222824) : Colors.white, ground = dark ? const Color(0xFF0F1411) : const Color(0xFFF5F8F5), ink = dark ? const Color(0xFFEBF0ED) : const Color(0xFF161E18);
  final primary = dark ? const Color(0xFF76D69A) : const Color(0xFF1F5C39), onPrimary = dark ? const Color(0xFF06150C) : Colors.white, error = dark ? const Color(0xFFFD978C) : const Color(0xFFA82E29);
  final scheme = ColorScheme.fromSeed(seedColor: const Color(0xFF1F5C39), brightness: brightness).copyWith(
    primary: primary, onPrimary: onPrimary, primaryContainer: hues['sage']!.$1.ground, onPrimaryContainer: hues['sage']!.$1.ink,
    secondaryContainer: Color.alphaBlend(ink.withValues(alpha: .1), surface), onSecondaryContainer: ink,
    surface: surface, onSurface: ink, onSurfaceVariant: shades.muted, surfaceTint: Colors.transparent, error: error, onError: dark ? const Color(0xFF2B0704) : Colors.white,
    outline: shades.muted, outlineVariant: shades.line, surfaceContainerLowest: surface, surfaceContainerLow: surface, surfaceContainer: surface, surfaceContainerHigh: surface, surfaceContainerHighest: ground,
    inverseSurface: dark ? const Color(0xFFE2E8E4) : const Color(0xFF243029), onInverseSurface: dark ? const Color(0xFF161E18) : const Color(0xFFF3F7F4), inversePrimary: dark ? const Color(0xFF1F5C39) : const Color(0xFFC6F073),
  );
  TextStyle style(double size, FontWeight weight, [double height = 1.4, double spacing = 0]) => TextStyle(fontFamily: 'Mona Sans', fontSize: size, fontWeight: weight, height: height, letterSpacing: spacing, color: ink);
  final text = TextTheme(
    headlineMedium: style(26, FontWeight.w700, 1.15, -.4), headlineSmall: style(22, FontWeight.w700, 1.2, -.3), titleLarge: style(19, FontWeight.w600, 1.25, -.2), titleMedium: style(16, FontWeight.w600, 1.3), titleSmall: style(14.5, FontWeight.w600, 1.3),
    bodyLarge: style(16, FontWeight.w400), bodyMedium: style(14.5, FontWeight.w400), bodySmall: style(12.5, FontWeight.w400, 1.35).copyWith(color: shades.muted),
    labelLarge: style(15, FontWeight.w600, 1.2), labelMedium: style(12.5, FontWeight.w500, 1.2), labelSmall: style(11.5, FontWeight.w500, 1.2),
  );
  final field = OutlineInputBorder(borderRadius: BorderRadius.circular(8), borderSide: BorderSide(color: shades.line));
  const shape = RoundedRectangleBorder(borderRadius: BorderRadius.all(Radius.circular(8)));
  return ThemeData(
    useMaterial3: true, brightness: brightness, colorScheme: scheme, fontFamily: 'Mona Sans', textTheme: text, scaffoldBackgroundColor: ground, extensions: [shades],
    splashFactory: InkSparkle.splashFactory, dividerTheme: DividerThemeData(color: shades.line, space: 1, thickness: 1),
    appBarTheme: AppBarTheme(backgroundColor: ground, surfaceTintColor: Colors.transparent, elevation: 0, scrolledUnderElevation: 0, centerTitle: false, toolbarHeight: 48, titleTextStyle: text.titleLarge, foregroundColor: ink),
    inputDecorationTheme: InputDecorationTheme(filled: true, fillColor: surface, isDense: true, contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 11), border: field, enabledBorder: field, focusedBorder: field.copyWith(borderSide: BorderSide(color: primary, width: 2)), hintStyle: TextStyle(color: shades.muted), labelStyle: TextStyle(color: shades.muted)),
    filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(shape: shape, padding: const EdgeInsets.symmetric(horizontal: 14), minimumSize: const Size(44, 44), tapTargetSize: MaterialTapTargetSize.shrinkWrap, textStyle: text.labelLarge)),
    textButtonTheme: TextButtonThemeData(style: TextButton.styleFrom(shape: shape, padding: const EdgeInsets.symmetric(horizontal: 10), minimumSize: const Size(44, 40), tapTargetSize: MaterialTapTargetSize.shrinkWrap, foregroundColor: primary, textStyle: text.labelLarge)),
    outlinedButtonTheme: OutlinedButtonThemeData(style: OutlinedButton.styleFrom(shape: shape, padding: const EdgeInsets.symmetric(horizontal: 14), minimumSize: const Size(44, 42), tapTargetSize: MaterialTapTargetSize.shrinkWrap, foregroundColor: ink, side: BorderSide(color: shades.line), textStyle: text.labelLarge)),
    iconButtonTheme: IconButtonThemeData(style: IconButton.styleFrom(minimumSize: const Size(44, 44), padding: EdgeInsets.zero, tapTargetSize: MaterialTapTargetSize.shrinkWrap)),
    listTileTheme: const ListTileThemeData(contentPadding: EdgeInsets.symmetric(horizontal: 12), minTileHeight: 44, minVerticalPadding: 5, horizontalTitleGap: 12),
    bottomSheetTheme: BottomSheetThemeData(backgroundColor: surface, modalBackgroundColor: surface, shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(16)))),
    // Not see-through, or the clock above it would be drawn for a dark ground.
    datePickerTheme: DatePickerThemeData(rangePickerBackgroundColor: surface, rangePickerHeaderBackgroundColor: surface, rangePickerHeaderForegroundColor: scheme.onSurface),
    dialogTheme: DialogThemeData(backgroundColor: surface, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)), titleTextStyle: text.titleLarge, contentTextStyle: text.bodyMedium),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: surface, height: 56, indicatorColor: Colors.transparent, elevation: 0,
      labelTextStyle: WidgetStateProperty.resolveWith((states) => text.labelMedium!.copyWith(color: states.contains(WidgetState.selected) ? primary : shades.muted)),
      iconTheme: WidgetStateProperty.resolveWith((states) => IconThemeData(size: 23, color: states.contains(WidgetState.selected) ? primary : shades.muted)),
    ),
    snackBarTheme: SnackBarThemeData(behavior: SnackBarBehavior.floating, shape: shape, contentTextStyle: text.bodyMedium!.copyWith(color: scheme.onInverseSurface), actionTextColor: scheme.inversePrimary),
    switchTheme: SwitchThemeData(trackOutlineColor: WidgetStatePropertyAll(shades.line)),
  );
}
