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
// - si la largeur manque, les cases passent à la ligne une à une, en gardant la même largeur, accolées aux lignes
//   voisines ; seuls les coins extérieurs de l'ensemble sont arrondis (cf. roundOuterCorners)
// - case active : texte en gras, fond activeBackgroundColor, bordure de 2 px (borderActiveColor) par-dessus ses voisines
// - la largeur ne change pas avec la sélection : chaque libellé réserve la largeur de sa version en gras
// - survol d'une case inactive : fond hoverBackgroundColor, curseur main (case active : curseur normal)
// args : [[{ isActive, onAction }, texte ou { text, icon }], ...], ou [[valeur, texte ou { text, icon }], ...] avec
// ctx.value / ctx.setValue
// - height : hauteur minimale des cases (36 par défaut) ; null : le contrôle prend la hauteur fixée par le parent (ex :
//   barre de section), comme commandButton
const radius = 5

// arrondit les coins de chaque case qui sont des coins extérieurs de l'ensemble, selon la répartition en lignes (recalculée
// quand la largeur change) : un coin est arrondi s'il n'a de voisine ni sur le côté ni au-dessus (ou au-dessous). Les
// cases ont toutes la même largeur et les lignes sont alignées à gauche : la case de la colonne c a une voisine
// au-dessous si la ligne suivante a plus de c cases
const roundOuterCorners = (node) => {
  const update = () => {
    const rows = []
    let lastTop = null
    Array.from(node.children).forEach((el) => {
      if (lastTop == null || Math.abs(el.offsetTop - lastTop) > 2) {
        rows.push([])
        lastTop = el.offsetTop
      }
      rows[rows.length - 1].push(el)
    })
    rows.forEach((row, r) =>
      row.forEach((el, c) => {
        const left = c > 0
        const right = c < row.length - 1
        const above = r > 0
        const below = r < rows.length - 1 && rows[r + 1].length > c
        const corner = (side, vertical) => (side || vertical ? 0 : radius) + "px"
        el.style.borderRadius = [
          corner(left, above),
          corner(right, above),
          corner(right, below),
          corner(left, below),
        ].join(" ")
      })
    )
  }
  update()
  if (typeof ResizeObserver === "undefined") return () => {}
  const observer = new ResizeObserver(update)
  observer.observe(node)
  return () => observer.disconnect()
}

// libellé, et des copies en gras invisibles et sans hauteur de tous les libellés du contrôle, qui réservent la largeur
// du plus large en gras : toutes les cases ont ainsi la même largeur, y compris quand elles passent à la ligne
const boldReservedLabel = (labelText, allLabels, textStyle) =>
  seq([
    child(seq([text(labelText), style(textStyle)])),
    ...allLabels.map((reservedText) =>
      child(
        seq([
          text(reservedText),
          style(
            Object.assign({}, textStyle, {
              fontWeight: "bold",
              height: 0,
              overflow: "hidden",
              visibility: "hidden",
            })
          ),
        ])
      )
    ),
  ])

const segment = (
  { text: labelText, icon: iconDef },
  { onAction, isActive },
  allLabels,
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
        labelText && boldReservedLabel(labelText, allLabels, textStyle),
        style({
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          flex: "0 0 auto",
          boxSizing: "border-box",
          minHeight: height,
          padding: height == null ? "0 14px" : "4px 16px",
          lineHeight: "19px",
          textAlign: "center",
          userSelect: "none",
          position: "relative",
          // trait unique entre deux cases voisines, sur la même ligne ou d'une ligne à l'autre : chacune chevauche la
          // bordure de celle de gauche et de celle du dessus (compensé par le padding du contrôle)
          marginLeft: -1,
          marginTop: -1,
          // coins : cf. roundOuterCorners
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

    const labels = args.map(([, arg]) => (isString(arg) ? { text: arg } : arg))
    const allLabels = labels.map((l) => l.text).filter(Boolean)
    return child(
      seq(
        [
          style({
            // cases de même largeur (cf. boldReservedLabel), passant à la ligne une à une si la largeur manque
            display: "inline-flex",
            flexWrap: "wrap",
            maxWidth: "100%",
            verticalAlign: "middle",
            boxSizing: "border-box",
            // compense les marges négatives des cases (cf. segment)
            padding: "1px 0 0 1px",
          }),
          height == null && style({ height: "100%" }),
          ...args.map(([{ isActive, onAction }], index) =>
            segment(
              labels[index],
              { isActive, onAction },
              allLabels,
              colors,
              height
            )
          ),
          roundOuterCorners,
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
