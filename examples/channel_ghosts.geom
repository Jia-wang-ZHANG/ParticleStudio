spacing 0.05
refine cylinder_wall 0.02 0.12 0.50
layers 2 cylinder_wall bottom_wall top_wall
ghost_layers 3

outer channel
line bottom_wall 0 0 4 0
line outlet      4 0 4 1
line top_wall    4 1 0 1
line inlet       0 1 0 0
end

hole cylinder
circle cylinder_wall 1 0.28 0.20 cw
end
