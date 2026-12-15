const orderedArgsCmp = require("../reaks/ctx-level-helpers/orderedArgs")
const isString = require("lodash/isString")
const defaults = require("lodash/defaults")
const seq = require("reaks/seq")
const child = require("reaks/child")
const text = require("reaks/text")
const style = require("reaks/style")
const onEvent = require("reaks/onEvent")
const icon = require("./icon").reaks

// boutons de choix exclusif, en contrôle segmenté (à la Material 3) :
// - cases de même largeur (celle de la plus large), chacune bordée d'un trait neutre, accolées en un rectangle à coins
//   arrondis
// - case active : texte en gras, fond activeBackgroundColor, bordure de 2 px (borderActiveColor) par-dessus ses voisines
// - la largeur ne change pas avec la sélection : chaque libellé réserve la largeur de sa version en gras
// - survol d'une case inactive : fond hoverBackgroundColor, curseur main (case active : curseur normal)
// args : [[{ isActive, onAction }, texte ou { text, icon }], ...], ou [[valeur, texte ou { text, icon }], ...] avec
// ctx.value / ctx.setValue
// - height : hauteur minimale des cases (36 par défaut) ; null : le contrôle prend la hauteur fixée par le parent (ex :
//   barre de section), comme commandButton
const radius = 5

// libellé, et sa copie en gras invisible et sans hauteur, qui réserve la largeur du gras
const boldReservedLabel = (labelText, textStyle) =>
  seq([
    child(seq([text(labelText), style(textStyle)])),
    child(
      seq([
        text(labelText),
        style(
          Object.assign({}, textStyle, {
            fontWeight: "bold",
            height: 0,
            overflow: "hidden",
            visibility: "hidden",
          })
        ),
      ])
    ),
  ])

const segment = (
  { text: labelText, icon: iconDef },
  { onAction, isActive },
  { index, count },
  colors,
  height
) => {
  const textColor = () =>
    isActive() ? colors.activeTextColor : colors.defaultTextColor
  const textStyle = { whiteSpace: "nowrap", fontSize: iconDef ? 12 : 15 }
  return child(
    seq(
      [
        // icône au-dessus du libellé
        iconDef &&
          child(
            seq([
              style({ display: "flex", justifyContent: "center" }),
              icon({ icon: iconDef, color: textColor }),
            ])
          ),
        labelText && boldReservedLabel(labelText, textStyle),
        style({
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          boxSizing: "border-box",
          minHeight: height,
          padding: height == null ? "0 14px" : "4px 16px",
          lineHeight: "19px",
          textAlign: "center",
          userSelect: "none",
          position: "relative",
          // trait unique entre deux cases : chacune chevauche la bordure de la précédente
          marginLeft: index > 0 ? -1 : 0,
          borderRadius:
            count === 1
              ? radius
              : index === 0
                ? `${radius}px 0 0 ${radius}px`
                : index === count - 1
                  ? `0 ${radius}px ${radius}px 0`
                  : 0,
          transition: "background-color 0.15s",
        }),
        style(() =>
          isActive()
            ? {
                // case active : rien à choisir (cf. survol), ni curseur main (ex : seule case affichée en lecture seule)
                cursor: "default",
                fontWeight: "bold",
                color: colors.activeTextColor,
                backgroundColor: colors.activeBackgroundColor,
                // bordure de 2 px : 1 px de plus à l'intérieur, sans changer la taille de la case
                border: `1px solid ${colors.borderActiveColor}`,
                boxShadow: `inset 0 0 0 1px ${colors.borderActiveColor}`,
                zIndex: 1,
              }
            : {
                cursor: "pointer",
                fontWeight: "normal",
                color: colors.defaultTextColor,
                backgroundColor: colors.defaultBackgroundColor || "transparent",
                border: `1px solid ${colors.borderColor}`,
                boxShadow: "none",
                zIndex: 0,
              }
        ),
        onEvent("click", (ev) => onAction(ev)),
        onEvent("mouseenter", (ev) => {
          if (!isActive())
            ev.currentTarget.style.backgroundColor = colors.hoverBackgroundColor
        }),
        onEvent("mouseleave", (ev) => {
          if (!isActive())
            ev.currentTarget.style.backgroundColor =
              colors.defaultBackgroundColor || "transparent"
        }),
      ].filter(Boolean)
    )
  )
}

module.exports = orderedArgsCmp(
  function (opts, args) {
    if (arguments.length === 1) {
      args = opts
      opts = {}
    }
    const {
      activeBackgroundColor = "white",
      defaultBackgroundColor = null,
      activeTextColor = "black",
      defaultTextColor = "black",
      borderColor = "rgba(0, 0, 0, 0.3)",
      borderActiveColor = "black",
      hoverBackgroundColor = "rgba(0, 0, 0, 0.05)",
      height = 36,
    } = opts
    const colors = {
      activeBackgroundColor,
      defaultBackgroundColor,
      activeTextColor,
      defaultTextColor,
      borderColor,
      borderActiveColor,
      hoverBackgroundColor,
    }

    return child(
      seq(
        [
          style({
            // colonnes de même largeur (celle de la plus large case)
            display: "inline-grid",
            gridAutoFlow: "column",
            gridAutoColumns: "1fr",
            verticalAlign: "middle",
          }),
          height == null && style({ height: "100%" }),
          ...args.map(([{ isActive, onAction }, arg], index) =>
            segment(
              isString(arg) ? { text: arg } : arg,
              { isActive, onAction },
              { index, count: args.length },
              colors,
              height
            )
          ),
        ].filter(Boolean)
      )
    )
  },
  {
    itemArg: function (opts, items) {
      if (arguments.length === 1) {
        items = opts
        opts = {}
      }
      return [
        defaults({}, opts, {
          activeBackgroundColor: (ctx) => ctx.colors.lightPrimary || "white",
          activeTextColor: (ctx) => ctx.colors.darkText,
          defaultTextColor: (ctx) => ctx.colors.darkText,
          borderActiveColor: (ctx) =>
            ctx.colors.darkPrimary || ctx.colors.primary,
        }),
        items,
      ]
    },
    itemArgMap: (itemArg) => {
      let [opts, cmp] = itemArg
      if (isString(opts)) {
        const activeValue = opts
        opts = {
          isActive: (ctx) => () => ctx.value() === activeValue,
          onAction: (ctx) => () => ctx.setValue(activeValue),
        }
      }
      return [opts, cmp]
    },
  }
)
